import { useState } from 'react'
import { useAppStore } from '../stores/AppStore'

export default function WalletManager() {
	const store = useAppStore()
	const [restoreMnemonic, setRestoreMnemonic] = useState('')
	const [copiedField, setCopiedField] = useState('')

	const handleCreateWallet = async () => {
		try {
			await store.createWallet()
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
					<p className="muted">Create or restore a Cardano Preprod wallet using @hydra-sdk/core.</p>
				</div>
				<div className="actions-row">
					<button
						className="btn btn-primary"
						onClick={handleCreateWallet}
						disabled={store.loading}
					>
						{store.loading ? 'Working...' : 'Generate New Wallet'}
					</button>
					{store.isWalletInitialized && (
						<button
							className="btn btn-secondary"
							onClick={() => store.updateBalance()}
							disabled={store.loading}
						>
							Refresh Balance
						</button>
					)}
				</div>
			</div>

			<form className="restore-form" onSubmit={handleRestoreWallet}>
				<label htmlFor="mnemonic-input" className="field-label">
					Restore from Mnemonic
				</label>
				<div className="input-row">
					<input
						id="mnemonic-input"
						type="text"
						className="input"
						value={restoreMnemonic}
						onChange={(e) => setRestoreMnemonic(e.target.value)}
						placeholder="Enter 24-word mnemonic phrase separated by spaces"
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

			{store.balanceError && (
				<div className="notice notice-warning">
					<strong>L1 Balance Notice:</strong> {store.balanceError}
				</div>
			)}

			{store.isWalletInitialized && store.walletAddresses ? (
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
						<code className="mono-box">{store.walletAddresses.stake}</code>
					</div>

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
				</div>
			) : (
				<div className="empty-state">
					No wallet loaded yet. Click <strong>Generate New Wallet</strong> or restore an existing mnemonic.
				</div>
			)}
		</section>
	)
}
