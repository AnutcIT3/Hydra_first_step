// src/services/TransactionService.ts
import { TxBuilder } from '@hydra-sdk/transaction'
import { CardanoWASM } from '@hydra-sdk/cardano-wasm'
import { DEFAULT_PROTOCOL_PARAMETERS, Deserializer, stringToHex } from '@hydra-sdk/core'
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

export interface MintPolicyInfo {
    nativeScript: CardanoWASM.NativeScript
    policyId: string
    scriptCbor: string
    paymentKeyHash: string
}

export interface MintTokenRequest {
    assetName: string
    quantity: string
    recipient?: string
    lovelace?: string
    expirySlot?: number
    metadata?: Record<string, any>
}

export interface MintTokenResult {
    txHash: string
    policyId: string
    assetName: string
    assetNameHex: string
    unit: string
    quantity: string
    scriptCbor: string
}

export interface BurnTokenRequest {
    policyId?: string
    assetName?: string
    assetNameHex?: string
    quantity: string
    scriptCbor?: string
    expirySlot?: number
}

export interface BurnTokenResult {
    txHash: string
    policyId: string
    assetNameHex: string
    unit: string
    burnedQuantity: string
}

export class TransactionService {
    async sendTransaction(request: TransactionRequest): Promise<string> {
        const baseAddress = walletService.getAddresses().base

        // Get UTxOs as UTxO[] for both L2 (Hydra) and L1
        const utxos = request.isHydra
            ? await hydraService.queryUTxO(baseAddress)
            : await walletService.queryUTxOs(baseAddress)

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
            .changeAddress(baseAddress)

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

        // Sign transaction (works for both CIP-30 browser wallets and mnemonic wallets)
        const signedTx = await walletService.signTx(txCbor, false)
        const txHash = Deserializer.deserializeTx(signedTx).transaction_hash().to_hex()

        // Submit transaction
        if (request.isHydra) {
            await hydraService.submitTransaction(signedTx, txHash)
        } else {
            await this.submitToL1(signedTx)
        }

        return txHash
    }

    private hexToBytes(hex: string): Uint8Array {
        const cleanHex = hex.trim()
        if (!cleanHex) {
            return new Uint8Array(0)
        }
        const bytes = new Uint8Array(cleanHex.length / 2)
        for (let i = 0; i < cleanHex.length; i += 2) {
            bytes[i / 2] = parseInt(cleanHex.slice(i, i + 2), 16)
        }
        return bytes
    }

    private hexToArrayBuffer(hex: string): ArrayBuffer {
        const bytes = this.hexToBytes(hex)
        return bytes.buffer as ArrayBuffer
    }

    private buildMultiAssetFromAmounts(
        amounts: Array<{ unit: string; quantity: string }>
    ): CardanoWASM.MultiAsset | null {
        const policyMap = new Map<string, Map<string, bigint>>()

        for (const asset of amounts) {
            if (asset.unit === 'lovelace') continue
            const policyId = asset.unit.slice(0, 56)
            const assetNameHex = asset.unit.slice(56)
            if (!policyMap.has(policyId)) {
                policyMap.set(policyId, new Map())
            }
            const assetMap = policyMap.get(policyId)!
            assetMap.set(assetNameHex, (assetMap.get(assetNameHex) ?? 0n) + BigInt(asset.quantity))
        }

        if (policyMap.size === 0) return null

        const multiAsset = CardanoWASM.MultiAsset.new()
        policyMap.forEach((assetMap, policyId) => {
            const assets = CardanoWASM.Assets.new()
            assetMap.forEach((qty, assetNameHex) => {
                assets.insert(
                    CardanoWASM.AssetName.new(this.hexToBytes(assetNameHex)),
                    CardanoWASM.BigNum.from_str(qty.toString())
                )
            })
            multiAsset.insert(CardanoWASM.ScriptHash.from_hex(policyId), assets)
        })

        return multiAsset
    }

    private toWasmUnspentOutputs(utxos: UTxO[]): CardanoWASM.TransactionUnspentOutputs {
        const wasmUtxos = CardanoWASM.TransactionUnspentOutputs.new()

        for (const utxo of utxos) {
            const input = CardanoWASM.TransactionInput.new(
                CardanoWASM.TransactionHash.from_hex(utxo.input.txHash),
                utxo.input.outputIndex
            )

            const lovelaceAmount = utxo.output.amount
                .filter((a) => a.unit === 'lovelace')
                .reduce((sum, a) => sum + BigInt(a.quantity), 0n)

            const multiAsset = this.buildMultiAssetFromAmounts(utxo.output.amount)
            const value = multiAsset
                ? CardanoWASM.Value.new_with_assets(
                      CardanoWASM.BigNum.from_str(lovelaceAmount.toString()),
                      multiAsset
                  )
                : CardanoWASM.Value.new(CardanoWASM.BigNum.from_str(lovelaceAmount.toString()))

            const output = CardanoWASM.TransactionOutput.new(
                CardanoWASM.Address.from_bech32(utxo.output.address),
                value
            )

            wasmUtxos.add(CardanoWASM.TransactionUnspentOutput.new(input, output))
        }

        return wasmUtxos
    }

    createNativeMintPolicy(paymentKeyHash: string, expirySlot?: number): MintPolicyInfo {
        const keyHash = CardanoWASM.Ed25519KeyHash.from_hex(paymentKeyHash)
        const pubKeyScript = CardanoWASM.NativeScript.new_script_pubkey(
            CardanoWASM.ScriptPubkey.new(keyHash)
        )

        let nativeScript: CardanoWASM.NativeScript
        if (expirySlot !== undefined) {
            const scripts = CardanoWASM.NativeScripts.new()
            scripts.add(pubKeyScript)
            scripts.add(
                CardanoWASM.NativeScript.new_timelock_expiry(
                    CardanoWASM.TimelockExpiry.new_timelockexpiry(
                        CardanoWASM.BigNum.from_str(String(expirySlot))
                    )
                )
            )
            nativeScript = CardanoWASM.NativeScript.new_script_all(
                CardanoWASM.ScriptAll.new(scripts)
            )
        } else {
            nativeScript = pubKeyScript
        }

        return {
            nativeScript,
            policyId: nativeScript.hash().to_hex(),
            scriptCbor: nativeScript.to_hex(),
            paymentKeyHash
        }
    }

    private resolveMintPolicy(
        paymentKeyHash: string,
        scriptCbor?: string,
        expirySlot?: number
    ): { nativeScript: CardanoWASM.NativeScript; policyId: string } {
        if (scriptCbor?.trim()) {
            const nativeScript = CardanoWASM.NativeScript.from_hex(scriptCbor.trim())
            return {
                nativeScript,
                policyId: nativeScript.hash().to_hex()
            }
        }

        const policy = this.createNativeMintPolicy(paymentKeyHash, expirySlot)
        return {
            nativeScript: policy.nativeScript,
            policyId: policy.policyId
        }
    }

    private splitMetadataString(value: string, maxBytes = 64): string | string[] {
        const encoder = new TextEncoder()
        if (encoder.encode(value).length <= maxBytes) {
            return value
        }

        const chunks: string[] = []
        let current = ''
        let currentBytes = 0

        for (const char of value) {
            const charBytes = encoder.encode(char).length
            if (currentBytes + charBytes > maxBytes) {
                chunks.push(current)
                current = char
                currentBytes = charBytes
            } else {
                current += char
                currentBytes += charBytes
            }
        }

        if (current) {
            chunks.push(current)
        }

        return chunks
    }

    private normalizeCip25Metadata(value: unknown): unknown {
        if (typeof value === 'string') {
            return this.splitMetadataString(value)
        }
        if (Array.isArray(value)) {
            return value.map((item) => this.normalizeCip25Metadata(item))
        }
        if (value && typeof value === 'object') {
            const result: Record<string, unknown> = {}
            for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
                result[key] = this.normalizeCip25Metadata(val)
            }
            return result
        }
        return value
    }

    /**
     * Mint native tokens on Cardano L1 using CardanoWASM NativeScript + MintBuilder
     * (used directly because @hydra-sdk/transaction@1.0.13 leaves _addMintToBuilder empty).
     */
    async mintToken(request: MintTokenRequest): Promise<MintTokenResult> {
        const assetNameStr = request.assetName.trim()
        if (!assetNameStr) {
            throw new Error('Asset name is required')
        }

        const mintQty = BigInt(request.quantity)
        if (mintQty <= 0n) {
            throw new Error('Mint quantity must be greater than 0')
        }

        const baseAddress = walletService.getAddresses().base
        const utxos = await walletService.queryUTxOs(baseAddress)

        if (!utxos.length) {
            throw new Error('No L1 UTxOs found for your address')
        }

        const { paymentCredentialHash } = Deserializer.deserializeAddress(baseAddress)
        if (!paymentCredentialHash) {
            throw new Error('Could not derive payment key hash from wallet address')
        }

        const policy = this.createNativeMintPolicy(paymentCredentialHash, request.expirySlot)
        const assetNameHex = stringToHex(assetNameStr)
        const assetName = CardanoWASM.AssetName.new(this.hexToBytes(assetNameHex))
        const unit = `${policy.policyId}${assetNameHex}`

        const recipientAddress = CardanoWASM.Address.from_bech32(
            request.recipient?.trim() || baseAddress
        )
        const changeAddress = CardanoWASM.Address.from_bech32(baseAddress)

        const txBuilderWasm = TxBuilder.getTxBuilder(DEFAULT_PROTOCOL_PARAMETERS)

        // Attach MintBuilder with positive quantity
        const mintBuilder = CardanoWASM.MintBuilder.new()
        const mintWitness = CardanoWASM.MintWitness.new_native_script(
            CardanoWASM.NativeScriptSource.new(policy.nativeScript)
        )
        mintBuilder.add_asset(mintWitness, assetName, CardanoWASM.Int.from_str(mintQty.toString()))
        txBuilderWasm.set_mint_builder(mintBuilder)

        // Build output containing minted token + sufficient min-ADA
        const multiAsset = CardanoWASM.MultiAsset.new()
        const assets = CardanoWASM.Assets.new()
        assets.insert(assetName, CardanoWASM.BigNum.from_str(mintQty.toString()))
        multiAsset.insert(CardanoWASM.ScriptHash.from_hex(policy.policyId), assets)

        const placeholderOutput = CardanoWASM.TransactionOutput.new(
            recipientAddress,
            CardanoWASM.Value.new_with_assets(CardanoWASM.BigNum.from_str('0'), multiAsset)
        )
        const minAda = TxBuilder.minAda(placeholderOutput, DEFAULT_PROTOCOL_PARAMETERS)
        const requestedLovelace = request.lovelace ? BigInt(request.lovelace) : 0n
        const minAdaBigInt = BigInt(minAda.to_str())
        const outputLovelace = requestedLovelace > minAdaBigInt ? requestedLovelace : minAdaBigInt

        txBuilderWasm.add_output(
            CardanoWASM.TransactionOutput.new(
                recipientAddress,
                CardanoWASM.Value.new_with_assets(
                    CardanoWASM.BigNum.from_str(outputLovelace.toString()),
                    multiAsset
                )
            )
        )

        // Optional CIP-25 metadata (label 721) — auto-split strings > 64 UTF-8 bytes
        if (request.metadata) {
            const generalMetadata = CardanoWASM.GeneralTransactionMetadata.new()
            const cip25Payload = {
                [policy.policyId]: {
                    [assetNameStr]: this.normalizeCip25Metadata(request.metadata)
                }
            }
            generalMetadata.insert(
                CardanoWASM.BigNum.from_str('721'),
                CardanoWASM.encode_json_str_to_metadatum(
                    JSON.stringify(cip25Payload),
                    CardanoWASM.MetadataJsonSchema.NoConversions
                )
            )
            const auxData = CardanoWASM.AuxiliaryData.new()
            auxData.set_metadata(generalMetadata)
            txBuilderWasm.set_auxiliary_data(auxData)
        }

        if (request.expirySlot !== undefined) {
            txBuilderWasm.set_ttl_bignum(CardanoWASM.BigNum.from_str(String(request.expirySlot)))
        }

        txBuilderWasm.add_required_signer(CardanoWASM.Ed25519KeyHash.from_hex(paymentCredentialHash))

        txBuilderWasm.add_inputs_from(
            this.toWasmUnspentOutputs(utxos),
            CardanoWASM.CoinSelectionStrategyCIP2.LargestFirstMultiAsset
        )
        txBuilderWasm.add_change_if_needed(changeAddress)

        const tx = txBuilderWasm.build_tx()
        const signedTx = await walletService.signTx(tx.to_hex(), true)
        const txHash = Deserializer.deserializeTx(signedTx).transaction_hash().to_hex()

        await this.submitToL1(signedTx)

        return {
            txHash,
            policyId: policy.policyId,
            assetName: assetNameStr,
            assetNameHex,
            unit,
            quantity: mintQty.toString(),
            scriptCbor: policy.scriptCbor
        }
    }

    /**
     * Burn native tokens on Cardano L1 using the same NativeScript minting policy.
     */
    async burnToken(request: BurnTokenRequest): Promise<BurnTokenResult> {
        const burnQty = BigInt(request.quantity)
        if (burnQty <= 0n) {
            throw new Error('Burn quantity must be greater than 0')
        }

        const assetNameHex =
            request.assetNameHex !== undefined
                ? request.assetNameHex.trim()
                : request.assetName
                  ? stringToHex(request.assetName.trim())
                  : ''

        const baseAddress = walletService.getAddresses().base
        const utxos = await walletService.queryUTxOs(baseAddress)

        if (!utxos.length) {
            throw new Error('No L1 UTxOs found for your address')
        }

        const { paymentCredentialHash } = Deserializer.deserializeAddress(baseAddress)
        if (!paymentCredentialHash) {
            throw new Error('Could not derive payment key hash from wallet address')
        }

        const { nativeScript, policyId } = this.resolveMintPolicy(
            paymentCredentialHash,
            request.scriptCbor,
            request.expirySlot
        )

        if (request.policyId?.trim() && request.policyId.trim() !== policyId) {
            throw new Error(
                `Policy ID mismatch: expected ${policyId} from script, got ${request.policyId.trim()}`
            )
        }

        const unit = `${policyId}${assetNameHex}`
        const availableQty = utxos
            .flatMap((u) => u.output.amount)
            .filter((a) => a.unit === unit)
            .reduce((sum, a) => sum + BigInt(a.quantity), 0n)

        if (availableQty < burnQty) {
            throw new Error(
                `Insufficient token balance to burn. Available: ${availableQty.toString()}, requested: ${burnQty.toString()}`
            )
        }

        const assetName = CardanoWASM.AssetName.new(this.hexToBytes(assetNameHex))
        const changeAddress = CardanoWASM.Address.from_bech32(baseAddress)

        const txBuilderWasm = TxBuilder.getTxBuilder(DEFAULT_PROTOCOL_PARAMETERS)

        // Attach MintBuilder with negative quantity BEFORE selecting inputs so coin selection includes the token UTxO
        const mintBuilder = CardanoWASM.MintBuilder.new()
        const mintWitness = CardanoWASM.MintWitness.new_native_script(
            CardanoWASM.NativeScriptSource.new(nativeScript)
        )
        mintBuilder.add_asset(
            mintWitness,
            assetName,
            CardanoWASM.Int.from_str(`-${burnQty.toString()}`)
        )
        txBuilderWasm.set_mint_builder(mintBuilder)

        if (request.expirySlot !== undefined) {
            txBuilderWasm.set_ttl_bignum(CardanoWASM.BigNum.from_str(String(request.expirySlot)))
        }

        txBuilderWasm.add_required_signer(CardanoWASM.Ed25519KeyHash.from_hex(paymentCredentialHash))

        txBuilderWasm.add_inputs_from(
            this.toWasmUnspentOutputs(utxos),
            CardanoWASM.CoinSelectionStrategyCIP2.LargestFirstMultiAsset
        )
        txBuilderWasm.add_change_if_needed(changeAddress)

        const tx = txBuilderWasm.build_tx()
        const signedTx = await walletService.signTx(tx.to_hex(), true)
        const txHash = Deserializer.deserializeTx(signedTx).transaction_hash().to_hex()

        await this.submitToL1(signedTx)

        return {
            txHash,
            policyId,
            assetNameHex,
            unit,
            burnedQuantity: burnQty.toString()
        }
    }

    private async submitToL1(txCbor: string): Promise<void> {
        // When connected via a CIP-30 browser wallet (e.g. Eternl), submit straight through the wallet
        if (walletService.isBrowserWallet()) {
            await walletService.submitTxViaBrowser(txCbor)
            return
        }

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

        const baseAddress = walletService.getAddresses().base
        const utxos = await walletService.queryUTxOs(baseAddress)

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
            .changeAddress(baseAddress)
            .complete()

        const signedTx = await walletService.signTx(tx.to_hex(), true)
        await this.submitToL1(signedTx)

        return Deserializer.deserializeTx(signedTx).transaction_hash().to_hex()
    }
}

export const transactionService = new TransactionService()
