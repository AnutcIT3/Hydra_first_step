// src/stores/AppStore.ts
import { useSyncExternalStore } from 'react'
import type { UTxO } from '@hydra-sdk/core'
import { walletService } from '../services/WalletService'
import type {
    BrowserWalletInfo,
    WalletAddresses,
    WalletBalance,
    WalletMode
} from '../services/WalletService'
import { hydraService } from '../services/HydraService'
import type { HydraConfig } from '../services/HydraService'
import { transactionService } from '../services/TransactionService'
import type {
    BurnTokenRequest,
    BurnTokenResult,
    MintTokenRequest,
    MintTokenResult,
    TransactionRequest
} from '../services/TransactionService'

export interface HydraMessageEntry {
    tag?: string
    timestamp: string
    [key: string]: any
}

export interface AppState {
    // Wallet state
    isWalletInitialized: boolean
    walletMode: WalletMode | null
    connectedWalletName: string
    availableWallets: BrowserWalletInfo[]
    walletAddresses: WalletAddresses | null
    mnemonic: string
    balance: WalletBalance
    balanceError: string | null

    // Hydra state
    isHydraConnected: boolean
    headStatus: string
    hydraMessages: HydraMessageEntry[]
    hydraUtxos: UTxO[]
    l1Utxos: UTxO[]
    lastCommitTxId: string
    lastDecommitTxId: string

    // Transaction state
    pendingTransactions: string[]
    transactionHistory: Array<{
        txHash: string
        isHydra: boolean
        type?: 'tx' | 'mint' | 'burn'
        timestamp: string
    }>

    // Token state
    mintedTokens: MintTokenResult[]
    lastBurnResult: BurnTokenResult | null

    // UI state
    loading: boolean
    error: string | null
}

type Listener = () => void

let state: AppState = {
    isWalletInitialized: false,
    walletMode: null,
    connectedWalletName: '',
    availableWallets: [],
    walletAddresses: null,
    mnemonic: '',
    balance: { lovelace: '0', assets: [] },
    balanceError: null,

    isHydraConnected: false,
    headStatus: 'idle',
    hydraMessages: [],
    hydraUtxos: [],
    l1Utxos: [],
    lastCommitTxId: '',
    lastDecommitTxId: '',

    pendingTransactions: [],
    transactionHistory: [],

    mintedTokens: [],
    lastBurnResult: null,

    loading: false,
    error: null
}

const listeners = new Set<Listener>()
let hydraListenersBound = false

function emitChange() {
    listeners.forEach((listener) => listener())
}

function setState(patch: Partial<AppState> | ((prev: AppState) => Partial<AppState>)) {
    const partial = typeof patch === 'function' ? patch(state) : patch
    state = { ...state, ...partial }
    emitChange()
}

function subscribe(listener: Listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

function getSnapshot(): AppState {
    return state
}

function bindHydraListenersOnce() {
    if (hydraListenersBound) return
    hydraListenersBound = true

    hydraService.on('connected', () => {
        setState({ isHydraConnected: true })
    })

    hydraService.on('disconnected', () => {
        setState({
            isHydraConnected: false,
            headStatus: 'disconnected'
        })
    })

    hydraService.on('status', (status: string) => {
        setState({ headStatus: status })
    })

    hydraService.on('message', (message: any) => {
        setState((prev) => ({
            hydraMessages: [
                {
                    ...message,
                    timestamp: new Date().toISOString()
                },
                ...prev.hydraMessages
            ].slice(0, 50)
        }))
    })

    hydraService.on('error', (error: any) => {
        setState({
            error: formatError(error)
        })
    })
}

function formatError(error: unknown): string {
    console.error('[AppStore Error]', error)
    if (error instanceof Error) {
        return error.message
    }
    if (typeof error === 'string') {
        return error
    }
    if (error && typeof error === 'object') {
        const errObj = error as Record<string, unknown>
        if (typeof errObj.info === 'string') {
            return errObj.code !== undefined
                ? `Wallet error (${String(errObj.code)}): ${errObj.info}`
                : errObj.info
        }
        if (typeof errObj.message === 'string') {
            return errObj.message
        }
        try {
            return JSON.stringify(error)
        } catch {
            return String(error)
        }
    }
    return String(error)
}

function formatAda(lovelaceStr: string): string {
    try {
        const lovelace = BigInt(lovelaceStr || '0')
        const whole = lovelace / 1_000_000n
        const fraction = (lovelace % 1_000_000n).toString().padStart(6, '0')
        return `${whole.toString()}.${fraction} ADA`
    } catch {
        return '0.000000 ADA'
    }
}

export const appActions = {
    // Wallet actions
    refreshAvailableWallets() {
        const availableWallets = walletService.getAvailableBrowserWallets()
        setState({ availableWallets })
        return availableWallets
    },

    async connectBrowserWallet(walletKey: string) {
        setState({ loading: true, error: null, balanceError: null })

        try {
            const addresses = await walletService.connectBrowserWallet(walletKey)
            setState({
                isWalletInitialized: true,
                walletMode: 'browser',
                connectedWalletName: walletService.getConnectedWalletName(),
                walletAddresses: addresses,
                mnemonic: ''
            })
            await appActions.updateBalance()
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    async createWallet(mnemonic?: string) {
        setState({ loading: true, error: null, balanceError: null })

        try {
            await walletService.createWallet(mnemonic)
            setState({
                isWalletInitialized: true,
                walletMode: 'mnemonic',
                connectedWalletName: walletService.getConnectedWalletName(),
                walletAddresses: walletService.getAddresses(),
                mnemonic: walletService.getMnemonic()
            })
            await appActions.updateBalance()
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    disconnectWallet() {
        walletService.disconnect()
        setState({
            isWalletInitialized: false,
            walletMode: null,
            connectedWalletName: '',
            walletAddresses: null,
            mnemonic: '',
            balance: { lovelace: '0', assets: [] },
            balanceError: null
        })
    },

    async updateBalance() {
        if (!state.isWalletInitialized) return

        try {
            const balance = await walletService.getBalance()
            setState({ balance, balanceError: null })
        } catch (error: any) {
            // Keep UI usable even if L1 backend proxy isn't configured yet
            setState({
                balanceError: formatError(error) || 'Unable to fetch L1 balance'
            })
        }
    },

    // Hydra actions
    async connectHydra(config?: Partial<HydraConfig>) {
        setState({ loading: true, error: null })

        try {
            if (config) {
                hydraService.updateConfig(config)
            }

            bindHydraListenersOnce()
            await hydraService.connect()
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    async disconnectHydra() {
        await hydraService.disconnect()
    },

    async initHead() {
        setState({ error: null })
        try {
            await hydraService.initHead()
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        }
    },

    async closeHead() {
        setState({ error: null })
        try {
            await hydraService.closeHead()
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        }
    },

    async abortHead() {
        setState({ error: null })
        try {
            await hydraService.abortHead()
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        }
    },

    async fanoutHead() {
        setState({ error: null })
        try {
            await hydraService.fanoutHead()
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        }
    },

    async loadL1Utxos() {
        setState({ loading: true, error: null })
        try {
            const baseAddress = walletService.getAddresses().base
            const l1Utxos = await walletService.queryUTxOs(baseAddress)
            setState({ l1Utxos })
            return l1Utxos
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    async commitUtxos(utxos: UTxO[]) {
        setState({ loading: true, error: null, lastCommitTxId: '' })
        try {
            const result = await hydraService.commitUtxos(utxos)
            setState((prev) => ({
                lastCommitTxId: result.txId,
                pendingTransactions: [result.txId, ...prev.pendingTransactions],
                transactionHistory: [
                    {
                        txHash: result.txId,
                        isHydra: false,
                        type: 'tx',
                        timestamp: new Date().toISOString()
                    },
                    ...prev.transactionHistory
                ]
            }))
            return result
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    async decommitUtxo(utxo: UTxO, recipient?: string) {
        setState({ loading: true, error: null, lastDecommitTxId: '' })
        try {
            const { txId, result } = await hydraService.decommitUtxo(utxo, recipient)
            setState((prev) => ({
                lastDecommitTxId: txId,
                pendingTransactions: [txId, ...prev.pendingTransactions],
                transactionHistory: [
                    {
                        txHash: txId,
                        isHydra: true,
                        type: 'tx',
                        timestamp: new Date().toISOString()
                    },
                    ...prev.transactionHistory
                ]
            }))
            await appActions.refreshHydraUtxos()
            return { txId, result }
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    async refreshHydraUtxos() {
        setState({ error: null })
        try {
            const utxos = await hydraService.queryUTxO()
            setState({ hydraUtxos: utxos })
            return utxos
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        }
    },

    // Transaction actions
    async sendTransaction(request: TransactionRequest) {
        setState({ loading: true, error: null })

        try {
            const txHash = await transactionService.sendTransaction(request)
            setState((prev) => ({
                pendingTransactions: [txHash, ...prev.pendingTransactions],
                transactionHistory: [
                    {
                        txHash,
                        isHydra: Boolean(request.isHydra),
                        type: 'tx',
                        timestamp: new Date().toISOString()
                    },
                    ...prev.transactionHistory
                ]
            }))

            if (!request.isHydra) {
                setTimeout(() => {
                    void appActions.updateBalance()
                }, 2000)
            }

            return txHash
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    // Token actions
    async mintToken(request: MintTokenRequest) {
        setState({ loading: true, error: null })

        try {
            const result = await transactionService.mintToken(request)
            setState((prev) => ({
                pendingTransactions: [result.txHash, ...prev.pendingTransactions],
                transactionHistory: [
                    {
                        txHash: result.txHash,
                        isHydra: false,
                        type: 'mint',
                        timestamp: new Date().toISOString()
                    },
                    ...prev.transactionHistory
                ],
                mintedTokens: [result, ...prev.mintedTokens]
            }))

            setTimeout(() => {
                void appActions.updateBalance()
            }, 5000)

            return result
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    async burnToken(request: BurnTokenRequest) {
        setState({ loading: true, error: null, lastBurnResult: null })

        try {
            const result = await transactionService.burnToken(request)
            setState((prev) => ({
                pendingTransactions: [result.txHash, ...prev.pendingTransactions],
                transactionHistory: [
                    {
                        txHash: result.txHash,
                        isHydra: false,
                        type: 'burn',
                        timestamp: new Date().toISOString()
                    },
                    ...prev.transactionHistory
                ],
                lastBurnResult: result
            }))

            setTimeout(() => {
                void appActions.updateBalance()
            }, 5000)

            return result
        } catch (error: any) {
            setState({ error: formatError(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    // Utility actions
    clearError() {
        setState({ error: null })
    },

    clearMessages() {
        setState({ hydraMessages: [] })
    }
}

export function useAppStore() {
    const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

    return {
        ...snapshot,
        formattedBalance: formatAda(snapshot.balance.lovelace),
        canInitHead: snapshot.isHydraConnected && snapshot.headStatus === 'idle',
        canAbortHead: snapshot.isHydraConnected && snapshot.headStatus === 'initializing',
        canCommit: snapshot.isHydraConnected && snapshot.headStatus === 'initializing',
        canCloseHead: snapshot.isHydraConnected && snapshot.headStatus === 'open',
        canDecommit: snapshot.isHydraConnected && snapshot.headStatus === 'open',
        canFanoutHead: snapshot.isHydraConnected && snapshot.headStatus === 'fanoutpossible',
        canSendHydraTransaction: snapshot.isHydraConnected && snapshot.headStatus === 'open',
        ...appActions
    }
}
