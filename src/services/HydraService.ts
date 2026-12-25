// src/services/HydraService.ts
import { HydraBridge, HexcoreConnector } from '@hydra-sdk/bridge'
import type { UTxO } from '@hydra-sdk/core'

export interface HydraMessagePayload {
    tag?: string
    headStatus?: string
    headId?: string
    utxo?: Record<string, any>
    transactionId?: string
    transaction?: any
    validationError?: { reason?: string } | any
    snapshot?: {
        number?: number
        utxo?: Record<string, any>
    }
    [key: string]: any
}

export interface HydraConfig {
    url?: string
    token?: string
    useHexcore?: boolean
    verbose?: boolean
}

type EventListener = (...args: any[]) => void

class SimpleEventEmitter {
    private listeners = new Map<string, Set<EventListener>>()

    on(event: string, listener: EventListener): this {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, new Set())
        }
        this.listeners.get(event)!.add(listener)
        return this
    }

    off(event: string, listener: EventListener): this {
        this.listeners.get(event)?.delete(listener)
        return this
    }

    removeAllListeners(event?: string): this {
        if (event) {
            this.listeners.delete(event)
        } else {
            this.listeners.clear()
        }
        return this
    }

    emit(event: string, ...args: any[]): boolean {
        const set = this.listeners.get(event)
        if (!set || set.size === 0) return false
        set.forEach((listener) => listener(...args))
        return true
    }
}

export class HydraService extends SimpleEventEmitter {
    private bridge: HydraBridge | null = null
    private isConnected = false
    private headStatus = 'idle'
    private config: HydraConfig

    constructor(config: HydraConfig = {}) {
        super()
        this.config = {
            url: 'ws://localhost:4001',
            useHexcore: false,
            verbose: true,
            ...config
        }
    }

    getConfig(): Readonly<HydraConfig> {
        return { ...this.config }
    }

    updateConfig(partial: Partial<HydraConfig>): void {
        this.config = {
            ...this.config,
            ...partial
        }
    }

    async connect(): Promise<void> {
        try {
            if (this.bridge) {
                await this.disconnect()
            }

            if (this.config.useHexcore && this.config.token) {
                const connector = new HexcoreConnector(this.config.url!, {
                    socketIoOptions: {
                        auth: { token: this.config.token },
                        transports: ['websocket'],
                        timeout: 20000
                    },
                    namespace: 'hydra'
                })

                this.bridge = new HydraBridge({
                    connector,
                    verbose: this.config.verbose
                })
            } else {
                this.bridge = new HydraBridge({
                    url: this.config.url!,
                    verbose: this.config.verbose
                })
            }

            this.setupEventListeners()
            await this.bridge.connect()
        } catch (error) {
            console.error('Hydra connection error:', error)
            this.emit('error', error)
            throw error
        }
    }

    private setupEventListeners(): void {
        if (!this.bridge) return

        this.bridge.events.on('onConnected', () => {
            this.isConnected = true
            this.emit('connected')
        })

        this.bridge.events.on('onDisconnected', () => {
            this.isConnected = false
            this.headStatus = 'disconnected'
            this.emit('disconnected')
        })

        this.bridge.events.on('onConnectError', (error) => {
            console.error('Hydra Bridge error:', error)
            this.emit('error', error)
        })

        this.bridge.events.on('onMessage', (payload) => {
            this.handleHydraMessage(payload)
        })
    }

    private normalizeHeadStatus(status?: string): string {
        if (!status) return 'idle'
        const lower = status.toLowerCase()
        if (lower === 'final') return 'finalized'
        return lower
    }

    private handleHydraMessage(payload: HydraMessagePayload): void {
        // Always forward raw message so UI logs capture all Hydra events
        this.emit('message', payload)

        switch (payload.tag) {
            case 'Greetings':
                this.headStatus = this.normalizeHeadStatus(payload.headStatus)
                this.emit('status', this.headStatus)
                break

            case 'HeadIsInitializing':
                this.headStatus = 'initializing'
                this.emit('status', this.headStatus)
                break

            case 'HeadIsOpen':
                this.headStatus = 'open'
                this.emit('status', this.headStatus)
                this.emit('headOpen', {
                    headId: payload.headId,
                    utxo: payload.utxo
                })
                break

            case 'SnapshotConfirmed':
                this.emit('snapshot', {
                    number: payload.snapshot?.number,
                    utxoCount: Object.keys(payload.snapshot?.utxo || {}).length
                })
                break

            case 'HeadIsClosed':
                this.headStatus = 'closed'
                this.emit('status', this.headStatus)
                this.emit('headClosed')
                break

            case 'ReadyToFanout':
                this.headStatus = 'fanoutpossible'
                this.emit('status', this.headStatus)
                break

            case 'HeadIsFinalized':
                this.headStatus = 'finalized'
                this.emit('status', this.headStatus)
                this.emit('headFinalized')
                break

            case 'HeadIsAborted':
                this.headStatus = 'idle'
                this.emit('status', this.headStatus)
                break

            case 'TxValid':
                this.emit('transactionConfirmed', {
                    txId: payload.transactionId,
                    headId: payload.headId
                })
                break

            case 'TxInvalid':
                this.emit('transactionInvalid', {
                    transaction: payload.transaction,
                    error: payload.validationError
                })
                break
        }
    }

    async initHead(): Promise<void> {
        if (!this.bridge || !this.isConnected) {
            throw new Error('Not connected to Hydra Bridge')
        }

        if (this.headStatus !== 'idle') {
            throw new Error(`Cannot init head in state: ${this.headStatus}`)
        }

        this.bridge.commands.init()
    }

    async closeHead(): Promise<void> {
        if (!this.bridge || !this.isConnected) {
            throw new Error('Not connected to Hydra Bridge')
        }

        if (this.headStatus !== 'open') {
            throw new Error(`Cannot close head in state: ${this.headStatus}`)
        }

        this.bridge.commands.close()
    }

    async submitTransaction(txCbor: string, txId: string): Promise<any> {
        if (!this.bridge || !this.isConnected) {
            throw new Error('Not connected to Hydra Bridge')
        }

        if (this.headStatus !== 'open') {
            throw new Error('Head not open for transaction processing')
        }

        return this.bridge.submitTxSync(
            {
                type: 'Witnessed Tx ConwayEra',
                description: 'Ledger Cddl Format',
                cborHex: txCbor,
                txId
            },
            { timeout: 30000 }
        )
    }

    async queryUTxO(address?: string): Promise<UTxO[]> {
        if (!this.bridge || !this.isConnected) {
            throw new Error('Not connected to Hydra Bridge')
        }

        if (address) {
            return this.bridge.queryAddressUTxO(address)
        }

        await this.bridge.querySnapshotUtxo()
        return this.bridge.snapshotUtxoArray()
    }

    async disconnect(): Promise<void> {
        if (this.bridge) {
            this.bridge.events.all.clear()
            await this.bridge.disconnect()
            this.bridge = null
        }
        this.isConnected = false
        this.headStatus = 'disconnected'
        this.emit('disconnected')
    }

    getStatus(): { connected: boolean; headStatus: string } {
        return {
            connected: this.isConnected,
            headStatus: this.headStatus
        }
    }
}

export const hydraService = new HydraService()
