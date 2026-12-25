// src/services/TransactionService.ts
import { TxBuilder } from '@hydra-sdk/transaction'
import type { CardanoWASM } from '@hydra-sdk/cardano-wasm'
import { Deserializer } from '@hydra-sdk/core'
import type { UTxO } from '@hydra-sdk/core'
import { walletService } from './WalletService'
import { hydraService } from './HydraService'

export type PlutusVersion = 'V1' | 'V2' | 'V3'

export interface TransactionRequest {
    recipient: string
    amount: string
    assets?: Array<{ unit: string; quantity: string }>
    metadata?: string | object | number
    isHydra?: boolean
}

export interface ContractSpendRequest {
    scriptUtxo: UTxO
    scriptCbor: string
    redeemer: CardanoWASM.Redeemer
    recipient: string
    amount: string
    plutusVersion?: PlutusVersion
}

export class TransactionService {
    async sendTransaction(request: TransactionRequest): Promise<string> {
        const wallet = walletService.getWallet()
        const account = walletService.getAccount()

        // Get UTxOs as UTxO[] for both L2 (Hydra) and L1
        const utxos = request.isHydra
            ? await hydraService.queryUTxO(account.baseAddressBech32)
            : await walletService.queryUTxOs(account.baseAddressBech32)

        if (!utxos.length) {
            throw new Error(
                request.isHydra
                    ? 'No UTxOs found for your address in the open Hydra Head'
                    : 'No L1 UTxOs found for your address'
            )
        }

        // Prepare assets to send
        const outputs = [
            { unit: 'lovelace', quantity: request.amount },
            ...(request.assets || [])
        ]

        // Create TxBuilder
        const txBuilder = new TxBuilder({
            isHydra: Boolean(request.isHydra),
            params: request.isHydra ? { minFeeA: 0, minFeeB: 0 } : undefined
        })

        // Build transaction
        let builder = txBuilder
            .setInputs(utxos)
            .txOut(request.recipient, outputs)
            .changeAddress(account.baseAddressBech32)

        // Add metadata if present (CIP-20 message label 674)
        if (request.metadata) {
            builder = builder.metadataValue(674, request.metadata)
        }

        // Set fee (0 for Hydra)
        if (request.isHydra) {
            builder = builder.setFee('0')
        }

        // Complete transaction
        const tx = await builder.complete()
        const txCbor = tx.to_hex()

        // Sign transaction
        const signedTx = await wallet.signTx(txCbor, false, 0, 0)
        const txHash = Deserializer.deserializeTx(signedTx).transaction_hash().to_hex()

        // Submit transaction
        if (request.isHydra) {
            await hydraService.submitTransaction(signedTx, txHash)
        } else {
            await this.submitToL1(signedTx)
        }

        return txHash
    }

    private hexToArrayBuffer(hex: string): ArrayBuffer {
        const cleanHex = hex.trim()
        const bytes = new Uint8Array(cleanHex.length / 2)
        for (let i = 0; i < cleanHex.length; i += 2) {
            bytes[i / 2] = parseInt(cleanHex.slice(i, i + 2), 16)
        }
        return bytes.buffer
    }

    private async submitToL1(txCbor: string): Promise<void> {
        // Uses Koios Preprod API via Vite proxy (/api/koios -> https://preprod.koios.rest/api/v1)
        const response = await fetch('/api/koios/submittx', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/cbor'
            },
            body: this.hexToArrayBuffer(txCbor)
        })

        if (!response.ok) {
            const detail = await response.text().catch(() => '')
            throw new Error(
                `Transaction submission failed (${response.status})${detail ? `: ${detail}` : ''}`
            )
        }
    }

    async buildContractTransaction(request: ContractSpendRequest): Promise<string> {
        const {
            scriptUtxo,
            scriptCbor,
            redeemer,
            recipient,
            amount,
            plutusVersion = 'V3'
        } = request

        const wallet = walletService.getWallet()
        const account = walletService.getAccount()
        const utxos = await walletService.queryUTxOs(account.baseAddressBech32)

        // Find collateral UTxO (>= 5 ADA)
        const collateralUTxO = utxos.find((utxo) =>
            utxo.output.amount.some(
                (asset) => asset.unit === 'lovelace' && BigInt(asset.quantity) >= 5_000_000n
            )
        )

        if (!collateralUTxO) {
            throw new Error('No suitable collateral UTxO found (minimum 5 ADA)')
        }

        const txBuilder = new TxBuilder()
        const tx = await txBuilder
            .setInputs(utxos.filter((u) => u !== collateralUTxO))
            .txIn(
                scriptUtxo.input.txHash,
                scriptUtxo.input.outputIndex,
                scriptUtxo.output.amount,
                scriptUtxo.output.address
            )
            .spendingPlutusScript(plutusVersion)
            .txInScript(scriptCbor, plutusVersion)
            .txInRedeemerValue(redeemer)
            .txOut(recipient, [{ unit: 'lovelace', quantity: amount }])
            .txInCollateral(
                collateralUTxO.input.txHash,
                collateralUTxO.input.outputIndex,
                collateralUTxO.output.amount,
                collateralUTxO.output.address
            )
            .changeAddress(account.baseAddressBech32)
            .complete()

        const signedTx = await wallet.signTx(tx.to_hex())
        await this.submitToL1(signedTx)

        return Deserializer.deserializeTx(signedTx).transaction_hash().to_hex()
    }
}

export const transactionService = new TransactionService()
