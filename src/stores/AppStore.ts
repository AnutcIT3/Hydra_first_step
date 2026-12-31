// src/stores/AppStore.ts
import { useSyncExternalStore } from 'react'
import type { UTxO } from '@hydra-sdk/core'
import { walletService } from '../services/WalletService'
import type { WalletAddresses, WalletBalance } from '../services/WalletService'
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
    walletAddresses: WalletAddresses | null
    mnemonic: string
    balance: WalletBalance
    balanceError: string | null

    // Hydra state
    isHydraConnected: boolean
    headStatus: string
    hydraMessages: HydraMessageEntry[]
    hydraUtxos: UTxO[]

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
    walletAddresses: null,
    mnemonic: '',
    balance: { lovelace: '0', assets: [] },
    balanceError: null,

    isHydraConnected: false,
    headStatus: 'idle',
    hydraMessages: [],
    hydraUtxos: [],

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
            error: error?.message || String(error)
        })
    })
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
    async createWallet(mnemonic?: string) {
        setState({ loading: true, error: null, balanceError: null })

        try {
            await walletService.createWallet(mnemonic)
            setState({
                isWalletInitialized: true,
                walletAddresses: walletService.getAddresses(),
                mnemonic: walletService.getMnemonic()
            })
            await appActions.updateBalance()
        } catch (error: any) {
            setState({ error: error?.message || String(error) })
            throw error
        } finally {
            setState({ loading: false })
        }
    },

    async updateBalance() {
        if (!state.isWalletInitialized) return

        try {
            const balance = await walletService.getBalance()
            setState({ balance, balanceError: null })
        } catch (error: any) {
            // Keep UI usable even if L1 backend proxy isn't configured yet
            setState({
                balanceError: error?.message || 'Unable to fetch L1 balance'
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
            setState({ error: error?.message || String(error) })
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
            setState({ error: error?.message || String(error) })
            throw error
        }
    },

    async closeHead() {
        setState({ error: null })
        try {
            await hydraService.closeHead()
        } catch (error: any) {
            setState({ error: error?.message || String(error) })
            throw error
        }
    },

    async refreshHydraUtxos() {
        setState({ error: null })
        try {
            const utxos = await hydraService.queryUTxO()
            setState({ hydraUtxos: utxos })
            return utxos
        } catch (error: any) {
            setState({ error: error?.message || String(error) })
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
            setState({ error: error?.message || String(error) })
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
            setState({ error: error?.message || String(error) })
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
            setState({ error: error?.message || String(error) })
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
        canCloseHead: snapshot.isHydraConnected && snapshot.headStatus === 'open',
        canSendHydraTransaction: snapshot.isHydraConnected && snapshot.headStatus === 'open',
        ...appActions
    }
}
