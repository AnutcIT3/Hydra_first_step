import { useEffect, useState } from 'react'
import { appActions, useAppStore } from '../stores/AppStore'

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

export default function WalletManager() {
	const store = useAppStore()
	const [restoreMnemonic, setRestoreMnemonic] = useState('')
	const [copiedField, setCopiedField] = useState('')

	useEffect(() => {
		appActions.refreshAvailableWallets()
		// Re-scan briefly in case extensions inject window.cardano right after load
		const timer = setTimeout(() => {
			appActions.refreshAvailableWallets()
		}, 600)
		return () => clearTimeout(timer)
	}, [])

	const handleConnectBrowserWallet = async (walletKey) => {
		try {
			await store.connectBrowserWallet(walletKey)
		} catch {
			// Error state is handled by the store
		}
	}

	const handleRestoreWallet = async (event) => {
		event.preventDefault()
		if (!restoreMnemonic.trim()) return
		try {
			await store.createWallet(restoreMnemonic.trim())
			setRestoreMnemonic('')
		} catch {
			// Error state is handled by the store
		}
	}

	const handleCopy = async (label, value) => {
		try {
			await navigator.clipboard.writeText(value)
			setCopiedField(label)
			setTimeout(() => setCopiedField(''), 1500)
		} catch {
			// Ignore clipboard failures in restricted contexts
		}
	}

	return (
		<section className="panel">
			<div className="panel-header">
				<div>
					<h2>Wallet Manager</h2>
					<p className="muted">
						Connect an existing Cardano Preprod browser wallet (Eternl, Lace, Nami, Vespr...) via CIP-30.
					</p>
				</div>
				<div className="actions-row">
					{store.isWalletInitialized ? (
						<>
							<span className="badge badge-green">{store.connectedWalletName}</span>
							<button
								type="button"
								className="btn btn-secondary"
								onClick={() => store.updateBalance()}
								disabled={store.loading}
							>
								Refresh Balance
							</button>
							<button
								type="button"
								className="btn btn-danger"
								onClick={() => store.disconnectWallet()}
								disabled={store.loading}
							>
								Disconnect
							</button>
						</>
					) : (
						<button
							type="button"
							className="btn btn-secondary"
							onClick={() => store.refreshAvailableWallets()}
							disabled={store.loading}
						>
							Rescan Wallets
						</button>
					)}
				</div>
			</div>

			{/* CIP-30 Browser Wallet Picker */}
			{!store.isWalletInitialized && (
				<div className="subsection">
					<h3>Connect Browser Wallet (CIP-30)</h3>
					{store.availableWallets.length > 0 ? (
						<div className="actions-row">
							{store.availableWallets.map((w) => (
								<button
									key={w.key}
									type="button"
									className="btn btn-primary"
									onClick={() => handleConnectBrowserWallet(w.key)}
									disabled={store.loading}
									style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
								>
									{w.icon && (
										<img
											src={w.icon}
											alt=""
											style={{ width: '20px', height: '20px', objectFit: 'contain' }}
										/>
									)}
									<span>Connect {w.name}</span>
								</button>
							))}
						</div>
					) : (
						<div className="notice notice-warning">
							No Cardano CIP-30 browser wallet detected. Install <strong>Eternl</strong>,{' '}
							<strong>Lace</strong>, or <strong>Nami</strong>, enable DApp access, switch it to{' '}
							<strong>Preprod testnet</strong>, then click <strong>Rescan Wallets</strong>.
						</div>
					)}
				</div>
			)}

			{store.balanceError && (
				<div className="notice notice-warning">
					<strong>L1 Balance Notice:</strong> {store.balanceError}
				</div>
			)}

			{store.isWalletInitialized && store.walletAddresses ? (
				<>
					<div className="info-grid">
						<div className="info-card">
							<div className="info-card-header">
								<span className="field-label">Base Address (Preprod)</span>
								<button
									type="button"
									className="btn-link"
									onClick={() => handleCopy('base', store.walletAddresses.base)}
								>
									{copiedField === 'base' ? 'Copied' : 'Copy'}
								</button>
							</div>
							<code className="mono-box">{store.walletAddresses.base}</code>
						</div>

						<div className="info-card">
							<div className="info-card-header">
								<span className="field-label">Enterprise Address</span>
								<button
									type="button"
									className="btn-link"
									onClick={() => handleCopy('enterprise', store.walletAddresses.enterprise)}
								>
									{copiedField === 'enterprise' ? 'Copied' : 'Copy'}
								</button>
							</div>
							<code className="mono-box">{store.walletAddresses.enterprise}</code>
						</div>

						<div className="info-card">
							<div className="info-card-header">
								<span className="field-label">Stake / Reward Address</span>
								<button
									type="button"
									className="btn-link"
									onClick={() => handleCopy('stake', store.walletAddresses.stake)}
								>
									{copiedField === 'stake' ? 'Copied' : 'Copy'}
								</button>
							</div>
							<code className="mono-box">{store.walletAddresses.stake || '(unavailable)'}</code>
						</div>

						{store.walletMode === 'mnemonic' && store.mnemonic && (
							<div className="info-card">
								<div className="info-card-header">
									<span className="field-label">Mnemonic Phrase (keep secret)</span>
									<button
										type="button"
										className="btn-link"
										onClick={() => handleCopy('mnemonic', store.mnemonic)}
									>
										{copiedField === 'mnemonic' ? 'Copied' : 'Copy'}
									</button>
								</div>
								<code className="mono-box">{store.mnemonic}</code>
							</div>
						)}
					</div>

					<div className="subsection">
						<h3>Native Tokens ({store.balance.assets.length})</h3>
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
											</div>
											<code className="mono-box">Policy: {policyId}</code>
										</div>
									)
								})}
							</div>
						)}
					</div>
				</>
			) : (
				<div className="empty-state" style={{ marginTop: '16px' }}>
					No wallet connected yet. Choose a browser wallet above (recommended) or restore a Preprod test
					mnemonic below.
				</div>
			)}

			{/* Optional fallback: Restore existing test mnemonic */}
			<details className="subsection">
				<summary className="field-label" style={{ cursor: 'pointer' }}>
					Or restore a Preprod test wallet from 24-word mnemonic (advanced)
				</summary>
				<form className="restore-form" onSubmit={handleRestoreWallet} style={{ marginTop: '12px' }}>
					<div className="notice notice-warning">
						Only enter a <strong>Preprod test</strong> mnemonic. Never paste a Mainnet seed phrase with
						real funds.
					</div>
					<div className="input-row">
						<input
							id="mnemonic-input"
							type="text"
							className="input"
							value={restoreMnemonic}
							onChange={(e) => setRestoreMnemonic(e.target.value)}
							placeholder="Enter 24-word Preprod mnemonic phrase separated by spaces"
						/>
						<button
							type="submit"
							className="btn btn-secondary"
							disabled={store.loading || !restoreMnemonic.trim()}
						>
							Restore
						</button>
					</div>
				</form>
			</details>
		</section>
	)
}
