// src/services/WalletService.ts
import { AppWallet, NETWORK_ID } from '@hydra-sdk/core'
import type { UTxO } from '@hydra-sdk/core'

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

export class WalletService {
    private wallet: AppWallet | null = null
    private mnemonic: string[] = []
    private isInitialized = false

    async createWallet(mnemonic?: string): Promise<AppWallet> {
        const cleaned = mnemonic?.trim()
        const words = cleaned ? cleaned.split(/\s+/) : AppWallet.brew()
        this.mnemonic = words

        this.wallet = new AppWallet({
            networkId: NETWORK_ID.PREPROD,
            key: {
                type: 'mnemonic',
                words
            }
        })

        this.isInitialized = true
        return this.wallet
    }

    async restoreWallet(mnemonic: string): Promise<AppWallet> {
        return this.createWallet(mnemonic)
    }

    getWallet(): AppWallet {
        if (!this.wallet || !this.isInitialized) {
            throw new Error('Wallet not initialized')
        }
        return this.wallet
    }

    getAccount(accountIndex = 0, addressIndex = 0) {
        const wallet = this.getWallet()
        return wallet.getAccount(accountIndex, addressIndex)
    }

    async getBalance(address?: string): Promise<WalletBalance> {
        const account = this.getAccount()
        const targetAddress = address || account.baseAddressBech32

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
        // Uses Koios Preprod API via Vite proxy (/api/koios -> https://preprod.koios.rest/api/v1)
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
        this.getWallet()
        return this.mnemonic.join(' ')
    }

    getAddresses(): WalletAddresses {
        const account = this.getAccount()
        return {
            base: account.baseAddressBech32,
            stake: account.rewardAddressBech32,
            enterprise: account.enterpriseAddressBech32
        }
    }

    isWalletInitialized(): boolean {
        return this.isInitialized && this.wallet !== null
    }
}

export const walletService = new WalletService()
