import { useState } from 'react'
import { useAppStore } from '../stores/AppStore'

export default function TransactionBuilder() {
	const store = useAppStore()
	const [recipient, setRecipient] = useState('')
	const [amountAda, setAmountAda] = useState('2')
	const [metadataText, setMetadataText] = useState('')
	const [isHydra, setIsHydra] = useState(true)
	const [lastTxHash, setLastTxHash] = useState('')

	const handleSubmit = async (event) => {
		event.preventDefault()
		setLastTxHash('')

		const parsedAda = Number(amountAda)
		if (!recipient.trim() || Number.isNaN(parsedAda) || parsedAda <= 0) {
			return
		}

		const lovelace = Math.round(parsedAda * 1_000_000).toString()

		try {
			const txHash = await store.sendTransaction({
				recipient: recipient.trim(),
				amount: lovelace,
				metadata: metadataText.trim() ? { msg: metadataText.trim() } : undefined,
				isHydra
			})
			setLastTxHash(txHash)
			setMetadataText('')
		} catch {
			// Error state is handled by the store
		}
	}

	const canSubmit =
		store.isWalletInitialized &&
		!store.loading &&
		recipient.trim().length > 0 &&
		Number(amountAda) > 0 &&
		(!isHydra || store.canSendHydraTransaction)

	return (
		<section className="panel">
			<div className="panel-header">
				<div>
					<h2>Transaction Builder</h2>
					<p className="muted">Build, sign, and submit transactions on Hydra Layer 2 or Cardano Layer 1.</p>
				</div>
			</div>

			{!store.isWalletInitialized && (
				<div className="notice notice-warning">
					Initialize or restore a wallet in the <strong>Wallet</strong> tab before sending transactions.
				</div>
			)}

			{isHydra && !store.canSendHydraTransaction && (
				<div className="notice notice-info">
					Hydra Head must be connected and in <strong>open</strong> state to submit L2 transactions.
				</div>
			)}

			{!isHydra && (
				<div className="notice notice-info">
					L1 transactions use <strong>Koios Preprod API</strong> via Vite dev proxy (<code>/api/koios</code>).
					Restart <code>npm run dev</code> after config changes.
				</div>
			)}

			<form className="form-grid" onSubmit={handleSubmit}>
				<div className="radio-row">
					<label className="checkbox-row">
						<input
							type="radio"
							name="tx-network"
							checked={isHydra}
							onChange={() => setIsHydra(true)}
						/>
						<span>Hydra Layer 2 (0 fee)</span>
					</label>
					<label className="checkbox-row">
						<input
							type="radio"
							name="tx-network"
							checked={!isHydra}
							onChange={() => setIsHydra(false)}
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
						Amount (ADA)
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
						{store.loading ? 'Submitting...' : isHydra ? 'Send Hydra L2 Tx' : 'Send Cardano L1 Tx'}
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
										{tx.isHydra ? 'Hydra L2' : 'Cardano L1'}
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
