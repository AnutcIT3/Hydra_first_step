import { useState } from 'react'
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

export default function TokenManager() {
	const store = useAppStore()

	// Mint form state
	const [mintAssetName, setMintAssetName] = useState('')
	const [mintQuantity, setMintQuantity] = useState('1000')
	const [mintRecipient, setMintRecipient] = useState('')
	const [mintExpirySlot, setMintExpirySlot] = useState('')
	const [mintDescription, setMintDescription] = useState('')
	const [mintImage, setMintImage] = useState('')
	const [lastMintResult, setLastMintResult] = useState(null)

	// Burn form state
	const [burnPolicyId, setBurnPolicyId] = useState('')
	const [burnAssetNameHex, setBurnAssetNameHex] = useState('')
	const [burnAssetName, setBurnAssetName] = useState('')
	const [burnQuantity, setBurnQuantity] = useState('')
	const [burnScriptCbor, setBurnScriptCbor] = useState('')
	const [burnExpirySlot, setBurnExpirySlot] = useState('')

	const [copiedField, setCopiedField] = useState('')

	const handleCopy = async (label, value) => {
		try {
			await navigator.clipboard.writeText(value)
			setCopiedField(label)
			setTimeout(() => setCopiedField(''), 1500)
		} catch {
			// Ignore clipboard failures in restricted contexts
		}
	}

	const handleMint = async (event) => {
		event.preventDefault()
		setLastMintResult(null)

		const trimmedName = mintAssetName.trim()
		if (!trimmedName || !mintQuantity.trim()) return

		const metadata =
			mintDescription.trim() || mintImage.trim()
				? {
						name: trimmedName,
						...(mintDescription.trim() ? { description: mintDescription.trim() } : {}),
						...(mintImage.trim() ? { image: mintImage.trim() } : {})
					}
				: undefined

		const expirySlot = mintExpirySlot.trim() ? Number(mintExpirySlot.trim()) : undefined

		try {
			const result = await store.mintToken({
				assetName: trimmedName,
				quantity: mintQuantity.trim(),
				recipient: mintRecipient.trim() || undefined,
				expirySlot,
				metadata
			})
			setLastMintResult(result)
			setMintAssetName('')
			setMintDescription('')
			setMintImage('')
		} catch {
			// Error state is handled by the store
		}
	}

	const handleBurn = async (event) => {
		event.preventDefault()
		if (!burnQuantity.trim()) return

		const expirySlot = burnExpirySlot.trim() ? Number(burnExpirySlot.trim()) : undefined

		try {
			await store.burnToken({
				policyId: burnPolicyId.trim() || undefined,
				assetNameHex: burnAssetNameHex.trim() || undefined,
				assetName: burnAssetNameHex.trim() ? undefined : burnAssetName.trim() || undefined,
				quantity: burnQuantity.trim(),
				scriptCbor: burnScriptCbor.trim() || undefined,
				expirySlot
			})
			setBurnQuantity('')
		} catch {
			// Error state is handled by the store
		}
	}

	const prefillBurnFromMinted = (minted) => {
		setBurnPolicyId(minted.policyId)
		setBurnAssetNameHex(minted.assetNameHex)
		setBurnAssetName(minted.assetName)
		setBurnScriptCbor(minted.scriptCbor)
		setBurnQuantity(minted.quantity)
	}

	const prefillBurnFromBalance = (asset) => {
		const policyId = asset.unit.slice(0, 56)
		const assetNameHex = asset.unit.slice(56)
		const matchedMint = store.mintedTokens.find((t) => t.unit === asset.unit)

		setBurnPolicyId(policyId)
		setBurnAssetNameHex(assetNameHex)
		setBurnAssetName(decodeHexToText(assetNameHex))
		setBurnScriptCbor(matchedMint?.scriptCbor || '')
		setBurnQuantity(asset.quantity)
	}

	const canMint =
		store.isWalletInitialized &&
		!store.loading &&
		mintAssetName.trim().length > 0 &&
		/^\d+$/.test(mintQuantity.trim()) &&
		BigInt(mintQuantity.trim()) > 0n

	const canBurn =
		store.isWalletInitialized &&
		!store.loading &&
		/^\d+$/.test(burnQuantity.trim()) &&
		BigInt(burnQuantity.trim()) > 0n &&
		(burnAssetNameHex.trim().length > 0 || burnAssetName.trim().length > 0)

	return (
		<section className="panel">
			<div className="panel-header">
				<div>
					<h2>Token Manager (Mint &amp; Burn)</h2>
					<p className="muted">
						Mint and burn native tokens on Cardano Preprod using NativeScript + MintBuilder.
					</p>
				</div>
				{store.isWalletInitialized && (
					<button
						type="button"
						className="btn btn-secondary"
						onClick={() => store.updateBalance()}
						disabled={store.loading}
					>
						Refresh Balance
					</button>
				)}
			</div>

			{!store.isWalletInitialized && (
				<div className="notice notice-warning">
					Initialize or restore a wallet in the <strong>Wallet</strong> tab before minting or burning tokens.
				</div>
			)}

			<div className="notice notice-info">
				Uses <strong>Koios Preprod API</strong> via Vite dev proxy (<code>/api/koios</code>). Wait ~30–60s
				after submitting a transaction, then click <strong>Refresh Balance</strong> to see updated token
				balances.
			</div>

			{/* Mint Token Form */}
			<div className="subsection">
				<h3>Mint Native Token</h3>
				<form className="form-grid" onSubmit={handleMint}>
					<div className="field">
						<label htmlFor="mint-name" className="field-label">
							Asset Name
						</label>
						<input
							id="mint-name"
							type="text"
							className="input"
							value={mintAssetName}
							onChange={(e) => setMintAssetName(e.target.value)}
							placeholder="MyHydraToken"
						/>
					</div>

					<div className="field">
						<label htmlFor="mint-qty" className="field-label">
							Quantity (integer)
						</label>
						<input
							id="mint-qty"
							type="number"
							min="1"
							step="1"
							className="input"
							value={mintQuantity}
							onChange={(e) => setMintQuantity(e.target.value)}
						/>
					</div>

					<div className="field">
						<label htmlFor="mint-recipient" className="field-label">
							Recipient Address (optional, defaults to your Base Address)
						</label>
						<input
							id="mint-recipient"
							type="text"
							className="input"
							value={mintRecipient}
							onChange={(e) => setMintRecipient(e.target.value)}
							placeholder={store.walletAddresses?.base || 'addr_test1...'}
						/>
					</div>

					<div className="field">
						<label htmlFor="mint-expiry" className="field-label">
							Expiry Slot (optional, timelock policy)
						</label>
						<input
							id="mint-expiry"
							type="number"
							min="1"
							step="1"
							className="input"
							value={mintExpirySlot}
							onChange={(e) => setMintExpirySlot(e.target.value)}
							placeholder="Leave empty for no expiry"
						/>
					</div>

					<div className="field">
						<label htmlFor="mint-description" className="field-label">
							CIP-25 Description (optional, label 721)
						</label>
						<input
							id="mint-description"
							type="text"
							className="input"
							value={mintDescription}
							onChange={(e) => setMintDescription(e.target.value)}
							placeholder="Test token minted with Hydra SDK"
						/>
					</div>

					<div className="field">
						<label htmlFor="mint-image" className="field-label">
							CIP-25 Image URL / IPFS (optional)
						</label>
						<input
							id="mint-image"
							type="text"
							className="input"
							value={mintImage}
							onChange={(e) => setMintImage(e.target.value)}
							placeholder="ipfs://..."
						/>
					</div>

					<div className="actions-row">
						<button type="submit" className="btn btn-primary" disabled={!canMint}>
							{store.loading ? 'Submitting...' : 'Mint Token'}
						</button>
					</div>
				</form>

				{lastMintResult && (
					<div className="notice notice-success">
						<div className="info-card-header">
							<strong>Token Minted!</strong>
							<button
								type="button"
								className="btn-link"
								onClick={() => prefillBurnFromMinted(lastMintResult)}
							>
								Use in Burn Form
							</button>
						</div>
						<div className="small">
							<div>
								<strong>Tx Hash:</strong> <code>{lastMintResult.txHash}</code>{' '}
								<button
									type="button"
									className="btn-link"
									onClick={() => handleCopy('mintTx', lastMintResult.txHash)}
								>
									{copiedField === 'mintTx' ? 'Copied' : 'Copy'}
								</button>
							</div>
							<div>
								<strong>Policy ID:</strong> <code>{lastMintResult.policyId}</code>{' '}
								<button
									type="button"
									className="btn-link"
									onClick={() => handleCopy('policyId', lastMintResult.policyId)}
								>
									{copiedField === 'policyId' ? 'Copied' : 'Copy'}
								</button>
							</div>
							<div>
								<strong>Unit:</strong> <code>{lastMintResult.unit}</code>
							</div>
						</div>
					</div>
				)}
			</div>

			{/* Wallet Native Tokens */}
			<div className="subsection">
				<h3>Wallet Native Tokens ({store.balance.assets.length})</h3>
				{store.balance.assets.length === 0 ? (
					<div className="empty-state">No native tokens found in this wallet yet.</div>
				) : (
					<div className="log-list">
						{store.balance.assets.map((asset) => {
							const policyId = asset.unit.slice(0, 56)
							const assetNameHex = asset.unit.slice(56)
							const label = decodeHexToText(assetNameHex) || '(unnamed)'
							return (
								<div key={asset.unit} className="log-item">
									<div className="log-item-head">
										<span className="badge badge-blue">
											{label} — {asset.quantity}
										</span>
										<button
											type="button"
											className="btn-link"
											onClick={() => prefillBurnFromBalance(asset)}
										>
											Select to Burn
										</button>
									</div>
									<code className="mono-box">Policy: {policyId}</code>
									<code className="mono-box">Hex: {assetNameHex || '(empty)'}</code>
								</div>
							)
						})}
					</div>
				)}
			</div>

			{/* Burn Token Form */}
			<div className="subsection">
				<h3>Burn Native Token</h3>
				<form className="form-grid" onSubmit={handleBurn}>
					<div className="field">
						<label htmlFor="burn-policy" className="field-label">
							Policy ID (optional if using your default wallet policy)
						</label>
						<input
							id="burn-policy"
							type="text"
							className="input"
							value={burnPolicyId}
							onChange={(e) => setBurnPolicyId(e.target.value)}
							placeholder="56-character hex policy ID"
						/>
					</div>

					<div className="field">
						<label htmlFor="burn-name-hex" className="field-label">
							Asset Name (Hex)
						</label>
						<input
							id="burn-name-hex"
							type="text"
							className="input"
							value={burnAssetNameHex}
							onChange={(e) => setBurnAssetNameHex(e.target.value)}
							placeholder="Auto-filled when selecting a token"
						/>
					</div>

					<div className="field">
						<label htmlFor="burn-name" className="field-label">
							Asset Name (Plain Text — used if Hex is empty)
						</label>
						<input
							id="burn-name"
							type="text"
							className="input"
							value={burnAssetName}
							onChange={(e) => setBurnAssetName(e.target.value)}
							placeholder="MyHydraToken"
						/>
					</div>

					<div className="field">
						<label htmlFor="burn-qty" className="field-label">
							Quantity to Burn (integer)
						</label>
						<input
							id="burn-qty"
							type="number"
							min="1"
							step="1"
							className="input"
							value={burnQuantity}
							onChange={(e) => setBurnQuantity(e.target.value)}
							placeholder="500"
						/>
					</div>

					<div className="field">
						<label htmlFor="burn-script" className="field-label">
							Policy Script CBOR (optional — auto-filled for tokens minted in this session)
						</label>
						<input
							id="burn-script"
							type="text"
							className="input"
							value={burnScriptCbor}
							onChange={(e) => setBurnScriptCbor(e.target.value)}
							placeholder="Leave empty to derive from your wallet key"
						/>
					</div>

					<div className="field">
						<label htmlFor="burn-expiry" className="field-label">
							Expiry Slot (required if policy uses timelock)
						</label>
						<input
							id="burn-expiry"
							type="number"
							min="1"
							step="1"
							className="input"
							value={burnExpirySlot}
							onChange={(e) => setBurnExpirySlot(e.target.value)}
							placeholder="Leave empty if no expiry"
						/>
					</div>

					<div className="actions-row">
						<button type="submit" className="btn btn-danger" disabled={!canBurn}>
							{store.loading ? 'Submitting...' : 'Burn Token'}
						</button>
					</div>
				</form>

				{store.lastBurnResult && (
					<div className="notice notice-success">
						<div>
							<strong>Token Burned!</strong> Quantity: <code>{store.lastBurnResult.burnedQuantity}</code>
						</div>
						<div className="small">
							<div>
								<strong>Tx Hash:</strong> <code>{store.lastBurnResult.txHash}</code>
							</div>
							<div>
								<strong>Unit:</strong> <code>{store.lastBurnResult.unit}</code>
							</div>
						</div>
					</div>
				)}
			</div>

			{/* Minted in current session */}
			{store.mintedTokens.length > 0 && (
				<div className="subsection">
					<h3>Minted This Session ({store.mintedTokens.length})</h3>
					<div className="log-list">
						{store.mintedTokens.map((item) => (
							<div key={item.txHash} className="log-item">
								<div className="log-item-head">
									<span className="badge badge-blue">
										{item.assetName} ({item.quantity})
									</span>
									<button
										type="button"
										className="btn-link"
										onClick={() => prefillBurnFromMinted(item)}
									>
										Use in Burn Form
									</button>
								</div>
								<code className="mono-box">Tx: {item.txHash}</code>
								<code className="mono-box">Policy: {item.policyId}</code>
							</div>
						))}
					</div>
				</div>
			)}
		</section>
	)
}
