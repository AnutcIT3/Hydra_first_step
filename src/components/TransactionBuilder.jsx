import { useMemo, useState } from 'react'
import { useAppStore } from '../stores/AppStore'

function decodeHexToText(hex) {
	if (!hex) return ''
	try {
		const bytes = new Uint8Array(hex.length / 2)
		for (let i = 0; i < hex.length; i += 2) {
			bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16)
		}
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
	} catch {
		return hex
	}
}

function formatTokenLabel(unit) {
	const assetNameHex = unit.slice(56)
	return decodeHexToText(assetNameHex) || '(unnamed)'
}

function getTxBadgeLabel(tx) {
	if (tx.type === 'mint') return 'Mint'
	if (tx.type === 'burn') return 'Burn'
	return tx.isHydra ? 'Hydra L2' : 'Cardano L1'
}

export default function TransactionBuilder() {
	const store = useAppStore()
	const [recipient, setRecipient] = useState('')
	const [amountAda, setAmountAda] = useState('2')
	const [metadataText, setMetadataText] = useState('')
	const [isHydra, setIsHydra] = useState(true)
	const [lastTxHash, setLastTxHash] = useState('')

	// Native token selection state
	const [tokenUnit, setTokenUnit] = useState('')
	const [tokenQty, setTokenQty] = useState('')
	const [extraAssets, setExtraAssets] = useState([])

	// Aggregate available native tokens from either L2 snapshot UTxOs or L1 wallet balance
	const availableTokens = useMemo(() => {
		if (!isHydra) {
			return store.balance.assets || []
		}

		const myAddress = store.walletAddresses?.base
		const assetMap = new Map()

		for (const utxo of store.hydraUtxos || []) {
			if (myAddress && utxo.output?.address !== myAddress) continue
			for (const asset of utxo.output?.amount || []) {
				if (asset.unit === 'lovelace') continue
				assetMap.set(asset.unit, (assetMap.get(asset.unit) ?? 0n) + BigInt(asset.quantity))
			}
		}

		return Array.from(assetMap.entries()).map(([unit, qty]) => ({
			unit,
			quantity: qty.toString()
		}))
	}, [isHydra, store.balance.assets, store.hydraUtxos, store.walletAddresses?.base])

	const selectedTokenInfo = availableTokens.find((t) => t.unit === tokenUnit) || null

	const isTokenQtyValid = (() => {
		if (!tokenUnit) return true
		const trimmed = tokenQty.trim()
		if (!/^\d+$/.test(trimmed)) return false
		const parsed = BigInt(trimmed)
		if (parsed <= 0n) return false
		if (selectedTokenInfo && parsed > BigInt(selectedTokenInfo.quantity)) return false
		return true
	})()

	const handleNetworkChange = (nextIsHydra) => {
		setIsHydra(nextIsHydra)
		setTokenUnit('')
		setTokenQty('')
		setExtraAssets([])
	}

	const handleAddExtraAsset = () => {
		if (!tokenUnit || !isTokenQtyValid || !tokenQty.trim()) return

		setExtraAssets((prev) => {
			const filtered = prev.filter((item) => item.unit !== tokenUnit)
			return [...filtered, { unit: tokenUnit, quantity: tokenQty.trim() }]
		})
		setTokenUnit('')
		setTokenQty('')
	}

	const handleRemoveExtraAsset = (unit) => {
		setExtraAssets((prev) => prev.filter((item) => item.unit !== unit))
	}

	const buildAssetsPayload = () => {
		const merged = new Map()
		for (const item of extraAssets) {
			merged.set(item.unit, item.quantity)
		}
		if (tokenUnit && tokenQty.trim() && isTokenQtyValid) {
			merged.set(tokenUnit, tokenQty.trim())
		}
		return Array.from(merged.entries()).map(([unit, quantity]) => ({ unit, quantity }))
	}

	const handleSubmit = async (event) => {
		event.preventDefault()
		setLastTxHash('')

		const parsedAda = Number(amountAda)
		if (!recipient.trim() || Number.isNaN(parsedAda) || parsedAda <= 0 || !isTokenQtyValid) {
			return
		}

		const lovelace = Math.round(parsedAda * 1_000_000).toString()
		const assets = buildAssetsPayload()

		try {
			const txHash = await store.sendTransaction({
				recipient: recipient.trim(),
				amount: lovelace,
				assets: assets.length > 0 ? assets : undefined,
				metadata: metadataText.trim() ? { msg: metadataText.trim() } : undefined,
				isHydra
			})
			setLastTxHash(txHash)
			setMetadataText('')
			setTokenUnit('')
			setTokenQty('')
			setExtraAssets([])
		} catch {
			// Error state is handled by the store
		}
	}

	const hasAnyAssets = extraAssets.length > 0 || Boolean(tokenUnit)
	const canSubmit =
		store.isWalletInitialized &&
		!store.loading &&
		recipient.trim().length > 0 &&
		Number(amountAda) > 0 &&
		isTokenQtyValid &&
		(!isHydra || store.canSendHydraTransaction)

	return (
		<section className="panel">
			<div className="panel-header">
				<div>
					<h2>Transaction Builder</h2>
					<p className="muted">
						Build, sign, and submit ADA and native token transactions on Hydra Layer 2 or Cardano Layer 1.
					</p>
				</div>
				{store.isWalletInitialized && (
					<button
						type="button"
						className="btn btn-secondary"
						onClick={() => (isHydra ? store.refreshHydraUtxos() : store.updateBalance())}
						disabled={store.loading || (isHydra && !store.isHydraConnected)}
					>
						{isHydra ? 'Refresh L2 UTxOs' : 'Refresh Balance'}
					</button>
				)}
			</div>

			{!store.isWalletInitialized && (
				<div className="notice notice-warning">
					Connect a wallet in the <strong>Wallet</strong> tab before sending transactions.
				</div>
			)}

			{isHydra && !store.canSendHydraTransaction && (
				<div className="notice notice-info">
					Hydra Head must be connected and in <strong>open</strong> state to submit L2 transactions.
				</div>
			)}

			{!isHydra && (
				<div className="notice notice-info">
					{store.walletMode === 'browser' ? (
						<>
							Connected via <strong>{store.connectedWalletName}</strong>: L1 UTxOs and submission go
							directly through your browser wallet.
						</>
					) : (
						<>
							L1 transactions use <strong>Koios Preprod API</strong> via Vite dev proxy (
							<code>/api/koios</code>).
						</>
					)}
				</div>
			)}

			<form className="form-grid" onSubmit={handleSubmit}>
				<div className="radio-row">
					<label className="checkbox-row">
						<input
							type="radio"
							name="tx-network"
							checked={isHydra}
							onChange={() => handleNetworkChange(true)}
						/>
						<span>Hydra Layer 2 (0 fee)</span>
					</label>
					<label className="checkbox-row">
						<input
							type="radio"
							name="tx-network"
							checked={!isHydra}
							onChange={() => handleNetworkChange(false)}
						/>
						<span>Cardano Layer 1 (Preprod)</span>
					</label>
				</div>

				<div className="field">
					<label htmlFor="tx-recipient" className="field-label">
						Recipient Address
					</label>
					<input
						id="tx-recipient"
						type="text"
						className="input"
						value={recipient}
						onChange={(e) => setRecipient(e.target.value)}
						placeholder="addr_test1..."
					/>
				</div>

				<div className="field">
					<label htmlFor="tx-amount" className="field-label">
						Amount (ADA){hasAnyAssets ? ' — keep at least ~1.5–2 ADA for min-ADA' : ''}
					</label>
					<input
						id="tx-amount"
						type="number"
						step="0.000001"
						min="0.000001"
						className="input"
						value={amountAda}
						onChange={(e) => setAmountAda(e.target.value)}
					/>
				</div>

				{/* Native Token selector */}
				<div className="subsection" style={{ marginTop: '4px' }}>
					<div className="field">
						<label htmlFor="tx-token" className="field-label">
							Send Native Token (optional)
						</label>
						{availableTokens.length === 0 ? (
							<p className="muted small">
								{isHydra
									? 'No native tokens found in your open Hydra Head snapshot UTxOs.'
									: 'No native tokens found in your L1 wallet.'}
							</p>
						) : (
							<div className="input-row">
								<select
									id="tx-token"
									className="input"
									value={tokenUnit}
									onChange={(e) => {
										setTokenUnit(e.target.value)
										setTokenQty('')
									}}
								>
									<option value="">-- Select a token --</option>
									{availableTokens.map((asset) => (
										<option key={asset.unit} value={asset.unit}>
											{formatTokenLabel(asset.unit)} (Available: {asset.quantity})
										</option>
									))}
								</select>

								<input
									type="number"
									min="1"
									step="1"
									className="input"
									style={{ maxWidth: '180px' }}
									value={tokenQty}
									onChange={(e) => setTokenQty(e.target.value)}
									placeholder="Quantity"
									disabled={!tokenUnit}
								/>

								{selectedTokenInfo && (
									<button
										type="button"
										className="btn btn-secondary"
										onClick={() => setTokenQty(selectedTokenInfo.quantity)}
									>
										Max
									</button>
								)}

								<button
									type="button"
									className="btn btn-secondary"
									onClick={handleAddExtraAsset}
									disabled={!tokenUnit || !tokenQty.trim() || !isTokenQtyValid}
								>
									Add
								</button>
							</div>
						)}

						{tokenUnit && tokenQty && !isTokenQtyValid && (
							<p className="small" style={{ color: '#dc2626', margin: '4px 0 0' }}>
								Enter a positive integer up to {selectedTokenInfo?.quantity || 'available balance'}.
							</p>
						)}

						{selectedTokenInfo && (
							<p className="muted small" style={{ marginTop: '4px' }}>
								Policy: <code>{selectedTokenInfo.unit.slice(0, 56)}</code>
							</p>
						)}
					</div>

					{extraAssets.length > 0 && (
						<div className="actions-row" style={{ marginTop: '10px' }}>
							{extraAssets.map((asset) => (
								<span key={asset.unit} className="badge badge-blue" style={{ gap: '8px' }}>
									{formatTokenLabel(asset.unit)} x {asset.quantity}
									<button
										type="button"
										className="btn-link"
										style={{ color: '#1e3a8a' }}
										onClick={() => handleRemoveExtraAsset(asset.unit)}
									>
										x
									</button>
								</span>
							))}
						</div>
					)}
				</div>

				<div className="field">
					<label htmlFor="tx-metadata" className="field-label">
						Metadata Message (optional, label 674)
					</label>
					<input
						id="tx-metadata"
						type="text"
						className="input"
						value={metadataText}
						onChange={(e) => setMetadataText(e.target.value)}
						placeholder="Hello from Hydra React App!"
					/>
				</div>

				<div className="actions-row">
					<button type="submit" className="btn btn-primary" disabled={!canSubmit}>
						{store.loading
							? 'Submitting...'
							: isHydra
								? hasAnyAssets
									? 'Send Hydra L2 Token Tx'
									: 'Send Hydra L2 Tx'
								: hasAnyAssets
									? 'Send Cardano L1 Token Tx'
									: 'Send Cardano L1 Tx'}
					</button>
				</div>
			</form>

			{lastTxHash && (
				<div className="notice notice-success">
					<strong>Transaction Submitted:</strong> <code>{lastTxHash}</code>
				</div>
			)}

			{store.transactionHistory.length > 0 && (
				<div className="subsection">
					<h3>Recent Transactions ({store.transactionHistory.length})</h3>
					<div className="log-list">
						{store.transactionHistory.map((tx) => (
							<div key={tx.txHash} className="log-item">
								<div className="log-item-head">
									<span className={`badge ${tx.isHydra ? 'badge-blue' : 'badge-gray'}`}>
										{getTxBadgeLabel(tx)}
									</span>
									<span className="muted small">{new Date(tx.timestamp).toLocaleTimeString()}</span>
								</div>
								<code className="mono-box">{tx.txHash}</code>
							</div>
						))}
					</div>
				</div>
			)}
		</section>
	)
}
