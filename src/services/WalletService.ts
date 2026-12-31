// src/services/WalletService.ts
import { CardanoWASM } from '@hydra-sdk/cardano-wasm'
import { AppWallet, NETWORK_ID } from '@hydra-sdk/core'
import type { UTxO } from '@hydra-sdk/core'

export type WalletMode = 'browser' | 'mnemonic'

export interface WalletAddresses {
    base: string
    stake: string
    enterprise: string
}

export interface WalletAssetBalance {
    unit: string
    quantity: string
}

export interface WalletBalance {
    lovelace: string
    assets: WalletAssetBalance[]
}

export interface BrowserWalletInfo {
    key: string
    name: string
    icon?: string
    apiVersion?: string
}

interface Cip30Api {
    getNetworkId: () => Promise<number>
    getUsedAddresses: () => Promise<string[]>
    getUnusedAddresses: () => Promise<string[]>
    getChangeAddress: () => Promise<string>
    getRewardAddresses: () => Promise<string[]>
    getUtxos: () => Promise<string[] | null | undefined>
    signTx: (tx: string, partialSign?: boolean) => Promise<string>
    submitTx: (tx: string) => Promise<string>
}

interface Cip30WalletProvider {
    name?: string
    icon?: string
    apiVersion?: string
    enable?: () => Promise<Cip30Api>
}

declare global {
    interface Window {
        cardano?: Record<string, Cip30WalletProvider>
    }
}

export class WalletService {
    private wallet: AppWallet | null = null
    private mnemonic: string[] = []
    private mode: WalletMode | null = null

    private browserApi: Cip30Api | null = null
    private browserWalletKey = ''
    private browserWalletName = ''
    private browserAddresses: WalletAddresses | null = null

    private isInitialized = false

    private hexToBytes(hex: string): Uint8Array {
        const cleanHex = hex.trim()
        if (!cleanHex) return new Uint8Array(0)
        const bytes = new Uint8Array(cleanHex.length / 2)
        for (let i = 0; i < cleanHex.length; i += 2) {
            bytes[i / 2] = parseInt(cleanHex.slice(i, i + 2), 16)
        }
        return bytes
    }

    private bytesToHex(bytes: Uint8Array): string {
        return Array.from(bytes)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('')
    }

    private decodeAddressHex(addrHex: string): string {
        return CardanoWASM.Address.from_bytes(this.hexToBytes(addrHex)).to_bech32()
    }

    private deriveEnterpriseAddress(baseBech32: string, networkId: number): string {
        try {
            const addr = CardanoWASM.Address.from_bech32(baseBech32)
            const baseAddr = CardanoWASM.BaseAddress.from_address(addr)
            if (!baseAddr) return baseBech32
            return CardanoWASM.EnterpriseAddress.new(networkId, baseAddr.payment_cred())
                .to_address()
                .to_bech32()
        } catch {
            return baseBech32
        }
    }

    private decodeCip30Utxos(rawUtxos: string[] | null | undefined): UTxO[] {
        if (!rawUtxos || rawUtxos.length === 0) return []

        return rawUtxos.map((utxoHex) => {
            const unspent = CardanoWASM.TransactionUnspentOutput.from_hex(utxoHex)
            const input = unspent.input()
            const output = unspent.output()
            const value = output.amount()

            const amounts: Array<{ unit: string; quantity: string }> = [
                { unit: 'lovelace', quantity: value.coin().to_str() }
            ]

            const multiAsset = value.multiasset()
            if (multiAsset) {
                const policyHashes = multiAsset.keys()
                for (let i = 0; i < policyHashes.len(); i++) {
                    const policyHash = policyHashes.get(i)
                    const policyHex = policyHash.to_hex()
                    const assets = multiAsset.get(policyHash)
                    if (!assets) continue
                    const assetNames = assets.keys()
                    for (let j = 0; j < assetNames.len(); j++) {
                        const assetName = assetNames.get(j)
                        const qty = assets.get(assetName)
                        if (!qty) continue
                        amounts.push({
                            unit: `${policyHex}${this.bytesToHex(assetName.name())}`,
                            quantity: qty.to_str()
                        })
                    }
                }
            }

            return {
                input: {
                    txHash: input.transaction_id().to_hex(),
                    outputIndex: input.index()
                },
                output: {
                    address: output.address().to_bech32(),
                    datumHash: output.data_hash()?.to_hex() ?? undefined,
                    amount: amounts
                }
            }
        })
    }

    getAvailableBrowserWallets(): BrowserWalletInfo[] {
        if (typeof window === 'undefined' || !window.cardano) return []

        const wallets: BrowserWalletInfo[] = []
        for (const [key, provider] of Object.entries(window.cardano)) {
            if (provider && typeof provider.enable === 'function') {
                wallets.push({
                    key,
                    name: provider.name || key,
                    icon: provider.icon,
                    apiVersion: provider.apiVersion
                })
            }
        }
        return wallets
    }

    async connectBrowserWallet(walletKey: string): Promise<WalletAddresses> {
        if (typeof window === 'undefined' || !window.cardano) {
            throw new Error('No Cardano browser wallet extension detected')
        }

        const provider = window.cardano[walletKey]
        if (!provider || typeof provider.enable !== 'function') {
            throw new Error(`Wallet "${walletKey}" is not installed or does not support CIP-30`)
        }

        const api = await provider.enable()
        const networkId = await api.getNetworkId()

        if (networkId !== NETWORK_ID.PREPROD) {
            throw new Error(
                `Wrong network detected (networkId=${networkId}). Please switch ${provider.name || walletKey} to Cardano Preprod testnet.`
            )
        }

        const [usedHex, unusedHex, changeHex, rewardHex] = await Promise.all([
            api.getUsedAddresses(),
            api.getUnusedAddresses(),
            api.getChangeAddress(),
            api.getRewardAddresses()
        ])

        const primaryHex = usedHex[0] || changeHex || unusedHex[0]
        if (!primaryHex) {
            throw new Error(`Could not read any address from ${provider.name || walletKey}`)
        }

        const base = this.decodeAddressHex(primaryHex)
        const stake = rewardHex[0] ? this.decodeAddressHex(rewardHex[0]) : ''
        const enterprise = this.deriveEnterpriseAddress(base, networkId)

        this.wallet = null
        this.mnemonic = []
        this.mode = 'browser'
        this.browserApi = api
        this.browserWalletKey = walletKey
        this.browserWalletName = provider.name || walletKey
        this.browserAddresses = { base, stake, enterprise }
        this.isInitialized = true

        return this.browserAddresses
    }

    async createWallet(mnemonic?: string): Promise<AppWallet> {
        const cleaned = mnemonic?.trim()
        const words = cleaned ? cleaned.split(/\s+/) : AppWallet.brew()

        const appWallet = new AppWallet({
            networkId: NETWORK_ID.PREPROD,
            key: {
                type: 'mnemonic',
                words
            }
        })

        this.browserApi = null
        this.browserWalletKey = ''
        this.browserWalletName = ''
        this.browserAddresses = null

        this.mnemonic = words
        this.wallet = appWallet
        this.mode = 'mnemonic'
        this.isInitialized = true
        return this.wallet
    }

    async restoreWallet(mnemonic: string): Promise<AppWallet> {
        if (!mnemonic.trim()) {
            throw new Error('Please enter your 24-word mnemonic phrase')
        }
        return this.createWallet(mnemonic)
    }

    disconnect(): void {
        this.wallet = null
        this.mnemonic = []
        this.mode = null
        this.browserApi = null
        this.browserWalletKey = ''
        this.browserWalletName = ''
        this.browserAddresses = null
        this.isInitialized = false
    }

    getWallet(): AppWallet {
        if (!this.wallet || this.mode !== 'mnemonic' || !this.isInitialized) {
            throw new Error('Mnemonic wallet not initialized')
        }
        return this.wallet
    }

    getAccount(accountIndex = 0, addressIndex = 0) {
        return this.getWallet().getAccount(accountIndex, addressIndex)
    }

    getWalletMode(): WalletMode | null {
        return this.mode
    }

    getConnectedWalletName(): string {
        if (!this.isInitialized) return ''
        return this.mode === 'browser' ? this.browserWalletName : 'Mnemonic Wallet'
    }

    getConnectedWalletKey(): string {
        return this.mode === 'browser' ? this.browserWalletKey : ''
    }

    isBrowserWallet(): boolean {
        return this.mode === 'browser' && this.browserApi !== null
    }

    async signTx(unsignedTxHex: string, partialSign = false): Promise<string> {
        if (!this.isInitialized) {
            throw new Error('Wallet not connected')
        }

        if (this.mode === 'browser' && this.browserApi) {
            const witnessHex = await this.browserApi.signTx(unsignedTxHex, partialSign)
            const tx = CardanoWASM.Transaction.from_hex(unsignedTxHex)
            const existingWitnessSet = tx.witness_set()
            const walletWitnessSet = CardanoWASM.TransactionWitnessSet.from_hex(witnessHex)

            const newVkeys = walletWitnessSet.vkeys()
            if (newVkeys) {
                const mergedVkeys = existingWitnessSet.vkeys() ?? CardanoWASM.Vkeywitnesses.new()
                for (let i = 0; i < newVkeys.len(); i++) {
                    mergedVkeys.add(newVkeys.get(i))
                }
                existingWitnessSet.set_vkeys(mergedVkeys)
            }

            return CardanoWASM.Transaction.new(
                tx.body(),
                existingWitnessSet,
                tx.auxiliary_data()
            ).to_hex()
        }

        return this.getWallet().signTx(unsignedTxHex, partialSign, 0, 0)
    }

    async submitTxViaBrowser(signedTxHex: string): Promise<string> {
        if (!this.browserApi) {
            throw new Error('No browser wallet connected')
        }
        return this.browserApi.submitTx(signedTxHex)
    }

    async getBalance(address?: string): Promise<WalletBalance> {
        if (!this.isInitialized) {
            throw new Error('Wallet not connected')
        }

        const targetAddress = address || this.getAddresses().base
        const utxos = await this.queryUTxOs(targetAddress)
        return this.calculateBalanceFromUTxOs(utxos)
    }

    calculateBalanceFromUTxOs(utxos: UTxO[]): WalletBalance {
        let lovelaceTotal = 0n
        const assetMap = new Map<string, bigint>()

        utxos.forEach((utxo) => {
            utxo.output.amount.forEach((asset) => {
                const qty = BigInt(asset.quantity)
                if (asset.unit === 'lovelace') {
                    lovelaceTotal += qty
                } else {
                    const current = assetMap.get(asset.unit) ?? 0n
                    assetMap.set(asset.unit, current + qty)
                }
            })
        })

        const assets = Array.from(assetMap.entries()).map(([unit, quantity]) => ({
            unit,
            quantity: quantity.toString()
        }))

        return {
            lovelace: lovelaceTotal.toString(),
            assets
        }
    }

    async queryUTxOs(address: string): Promise<UTxO[]> {
        // When connected via CIP-30 (e.g. Eternl), read UTxOs straight from the wallet extension
        if (this.mode === 'browser' && this.browserApi && address === this.browserAddresses?.base) {
            const rawUtxos = await this.browserApi.getUtxos()
            return this.decodeCip30Utxos(rawUtxos)
        }

        // Otherwise query Koios Preprod API via Vite dev proxy
        const response = await fetch('/api/koios/address_utxos', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json'
            },
            body: JSON.stringify({ _addresses: [address] })
        })

        const contentType = response.headers.get('content-type') || ''

        if (!response.ok) {
            const detail = await response.text().catch(() => '')
            throw new Error(
                `Failed to fetch L1 UTxOs from Koios (${response.status})${detail ? `: ${detail}` : ''}`
            )
        }

        if (!contentType.includes('application/json')) {
            throw new Error(
                'Koios proxy returned non-JSON response. Make sure you are running via `npm run dev` (Vite proxy enabled).'
            )
        }

        const koiosUtxos: Array<{
            tx_hash: string
            tx_index: number
            address: string
            value: string
            datum_hash?: string | null
            asset_list?: Array<{
                policy_id: string
                asset_name?: string | null
                quantity: string
            }> | null
        }> = await response.json()

        return koiosUtxos.map((item) => ({
            input: {
                txHash: item.tx_hash,
                outputIndex: item.tx_index
            },
            output: {
                address: item.address,
                datumHash: item.datum_hash ?? undefined,
                amount: [
                    { unit: 'lovelace', quantity: String(item.value) },
                    ...(item.asset_list || []).map((asset) => ({
                        unit: `${asset.policy_id}${asset.asset_name || ''}`,
                        quantity: String(asset.quantity)
                    }))
                ]
            }
        }))
    }

    getMnemonic(): string {
        if (this.mode !== 'mnemonic') return ''
        return this.mnemonic.join(' ')
    }

    getAddresses(): WalletAddresses {
        if (!this.isInitialized) {
            throw new Error('Wallet not connected')
        }

        if (this.mode === 'browser' && this.browserAddresses) {
            return { ...this.browserAddresses }
        }

        const account = this.getAccount()
        return {
            base: account.baseAddressBech32,
            stake: account.rewardAddressBech32,
            enterprise: account.enterpriseAddressBech32
        }
    }

    isWalletInitialized(): boolean {
        return this.isInitialized && (this.wallet !== null || this.browserApi !== null)
    }
}

export const walletService = new WalletService()
