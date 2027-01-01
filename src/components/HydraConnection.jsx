import { useState } from 'react'
import { useAppStore } from '../stores/AppStore'

const HEAD_STAGES = ['idle', 'initializing', 'open', 'closed', 'fanoutpossible', 'finalized']

function formatUtxoAda(utxo) {
	const lovelace = (utxo.output?.amount || [])
		.filter((a) => a.unit === 'lovelace')
		.reduce((sum, a) => sum + BigInt(a.quantity), 0n)
	const whole = lovelace / 1_000_000n
	const fraction = (lovelace % 1_000_000n).toString().padStart(6, '0')
	return `${whole.toString()}.${fraction} ADA`
}

function getTokenCount(utxo) {
	return (utxo.output?.amount || []).filter((a) => a.unit !== 'lovelace').length
}

function utxoKey(utxo) {
	return `${utxo.input.txHash}#${utxo.input.outputIndex}`
}

export default function HydraConnection() {
	const store = useAppStore()
	const [url, setUrl] = useState('ws://localhost:4001')
	const [useHexcore, setUseHexcore] = useState(false)
	const [token, setToken] = useState('')
	const [selectedCommitKeys, setSelectedCommitKeys] = useState([])
	const [decommitRecipient, setDecommitRecipient] = useState('')

	const handleConnect = async (event) => {
		event.preventDefault()
		try {
			await store.connectHydra({
				url: url.trim(),
				useHexcore,
				token: useHexcore ? token.trim() : undefined,
				verbose: true
			})
		} catch {
			// Error state is handled by the store
		}
	}

	const handleDisconnect = async () => {
		await store.disconnectHydra()
	}

	const handleInitHead = async () => {
		try {
			await store.initHead()
		} catch {
			// Error state is handled by the store
		}
	}

	const handleAbortHead = async () => {
		try {
			await store.abortHead()
		} catch {
			// Error state is handled by the store
		}
	}

	const handleCloseHead = async () => {
		try {
			await store.closeHead()
		} catch {
			// Error state is handled by the store
		}
	}

	const handleFanoutHead = async () => {
		try {
			await store.fanoutHead()
		} catch {
			// Error state is handled by the store
		}
	}

	const handleQueryUtxos = async () => {
		try {
			await store.refreshHydraUtxos()
		} catch {
			// Error state is handled by the store
		}
	}

	const handleLoadL1Utxos = async () => {
		try {
			const utxos = await store.loadL1Utxos()
			// Drop any stale selections no longer present
			const validKeys = new Set(utxos.map(utxoKey))
			setSelectedCommitKeys((prev) => prev.filter((k) => validKeys.has(k)))
		} catch {
			// Error state is handled by the store
		}
	}

	const toggleCommitSelection = (key) => {
		setSelectedCommitKeys((prev) =>
			prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
		)
	}

	const handleCommitSelected = async () => {
		const chosen = store.l1Utxos.filter((u) => selectedCommitKeys.includes(utxoKey(u)))
		if (chosen.length === 0) return
		try {
			await store.commitUtxos(chosen)
			setSelectedCommitKeys([])
		} catch {
			// Error state is handled by the store
		}
	}

	const handleEmptyCommit = async () => {
		try {
			await store.commitUtxos([])
		} catch {
			// Error state is handled by the store
		}
	}

	const handleDecommitUtxo = async (utxo) => {
		try {
			await store.decommitUtxo(utxo, decommitRecipient.trim() || undefined)
		} catch {
			// Error state is handled by the store
		}
	}

	return (
		<section className="panel">
			<div className="panel-header">
				<div>
					<h2>Hydra Node Connection</h2>
					<p className="muted">
						Manage the full Hydra Head lifecycle: Init, Commit, Abort, Decommit, Close, and Fanout.
					</p>
				</div>
				<span className={`badge ${store.isHydraConnected ? 'badge-green' : 'badge-gray'}`}>
					{store.isHydraConnected ? `Connected (${store.headStatus})` : 'Disconnected'}
				</span>
			</div>

			{/* Head lifecycle indicator */}
			<div className="actions-row" style={{ marginBottom: '16px' }}>
				{HEAD_STAGES.map((stage) => {
					const active = store.isHydraConnected && store.headStatus === stage
					return (
						<span key={stage} className={`badge ${active ? 'badge-blue' : 'badge-gray'}`}>
							{stage}
						</span>
					)
				})}
			</div>

			<form className="form-grid" onSubmit={handleConnect}>
				<div className="field">
					<label htmlFor="hydra-url" className="field-label">
						Hydra Node URL
					</label>
					<input
						id="hydra-url"
						type="text"
						className="input"
						value={url}
						onChange={(e) => setUrl(e.target.value)}
						placeholder="ws://localhost:4001"
						disabled={store.isHydraConnected}
					/>
				</div>

				<label className="checkbox-row">
					<input
						type="checkbox"
						checked={useHexcore}
						onChange={(e) => setUseHexcore(e.target.checked)}
						disabled={store.isHydraConnected}
					/>
					<span>Use Hexcore Connector (requires auth token)</span>
				</label>

				{useHexcore && (
					<div className="field">
						<label htmlFor="hydra-token" className="field-label">
							Hexcore Auth Token
						</label>
						<input
							id="hydra-token"
							type="password"
							className="input"
							value={token}
							onChange={(e) => setToken(e.target.value)}
							placeholder="Bearer / Socket.IO token"
							disabled={store.isHydraConnected}
						/>
					</div>
				)}

				<div className="actions-row">
					{!store.isHydraConnected ? (
						<button type="submit" className="btn btn-primary" disabled={store.loading || !url.trim()}>
							{store.loading ? 'Connecting...' : 'Connect Hydra'}
						</button>
					) : (
						<button type="button" className="btn btn-danger" onClick={handleDisconnect}>
							Disconnect
						</button>
					)}

					<button
						type="button"
						className="btn btn-secondary"
						onClick={handleInitHead}
						disabled={!store.canInitHead}
					>
						Init Head
					</button>

					<button
						type="button"
						className="btn btn-danger"
						onClick={handleAbortHead}
						disabled={!store.canAbortHead}
					>
						Abort Head
					</button>

					<button
						type="button"
						className="btn btn-secondary"
						onClick={handleCloseHead}
						disabled={!store.canCloseHead}
					>
						Close Head
					</button>

					<button
						type="button"
						className="btn btn-primary"
						onClick={handleFanoutHead}
						disabled={!store.canFanoutHead}
					>
						Fanout Head
					</button>

					<button
						type="button"
						className="btn btn-secondary"
						onClick={handleQueryUtxos}
						disabled={!store.isHydraConnected}
					>
						Query Snapshot UTxOs
					</button>
				</div>
			</form>

			{/* Commit UTxOs to Hydra Head */}
			<div className="subsection">
				<div className="info-card-header">
					<h3>Commit UTxOs to Head</h3>
					<button
						type="button"
						className="btn btn-secondary"
						onClick={handleLoadL1Utxos}
						disabled={!store.isWalletInitialized || store.loading}
					>
						Load L1 UTxOs
					</button>
				</div>

				{!store.isWalletInitialized && (
					<div className="notice notice-warning">
						Connect a wallet in the <strong>Wallet</strong> tab to load and commit L1 UTxOs.
					</div>
				)}

				{store.isHydraConnected && !store.canCommit && (
					<div className="notice notice-info">
						Commit is only available when the head is in <strong>initializing</strong> state.
					</div>
				)}

				{store.lastCommitTxId && (
					<div className="notice notice-success">
						<strong>Commit Submitted:</strong> <code>{store.lastCommitTxId}</code>
					</div>
				)}

				{store.l1Utxos.length > 0 ? (
					<div className="log-list">
						{store.l1Utxos.map((utxo) => {
							const key = utxoKey(utxo)
							const tokenCount = getTokenCount(utxo)
							const checked = selectedCommitKeys.includes(key)
							return (
								<label key={key} className="log-item" style={{ cursor: 'pointer', display: 'block' }}>
									<div className="log-item-head">
										<span className="checkbox-row">
											<input
												type="checkbox"
												checked={checked}
												onChange={() => toggleCommitSelection(key)}
											/>
											<code>{key}</code>
										</span>
										<span className="badge badge-blue">
											{formatUtxoAda(utxo)}
											{tokenCount > 0 ? ` + ${tokenCount} token${tokenCount > 1 ? 's' : ''}` : ''}
										</span>
									</div>
								</label>
							)
						})}
					</div>
				) : (
					<div className="empty-state">
						Click <strong>Load L1 UTxOs</strong> to select UTxOs to commit (or use Empty Commit).
					</div>
				)}

				<div className="actions-row" style={{ marginTop: '12px' }}>
					<button
						type="button"
						className="btn btn-primary"
						onClick={handleCommitSelected}
						disabled={!store.canCommit || !store.isWalletInitialized || store.loading || selectedCommitKeys.length === 0}
					>
						Commit Selected ({selectedCommitKeys.length})
					</button>
					<button
						type="button"
						className="btn btn-secondary"
						onClick={handleEmptyCommit}
						disabled={!store.canCommit || store.loading}
					>
						Empty Commit (0 UTxO)
					</button>
				</div>
			</div>

			{/* Snapshot UTxOs & Decommit */}
			<div className="subsection">
				<h3>Snapshot UTxOs &amp; Decommit ({store.hydraUtxos.length})</h3>

				<div className="field" style={{ marginBottom: '12px' }}>
					<label htmlFor="decommit-recipient" className="field-label">
						Decommit Recipient Address (optional, defaults to your Base Address)
					</label>
					<input
						id="decommit-recipient"
						type="text"
						className="input"
						value={decommitRecipient}
						onChange={(e) => setDecommitRecipient(e.target.value)}
						placeholder={store.walletAddresses?.base || 'addr_test1...'}
					/>
				</div>

				{store.lastDecommitTxId && (
					<div className="notice notice-success">
						<strong>Decommit Approved:</strong> <code>{store.lastDecommitTxId}</code>
					</div>
				)}

				{store.hydraUtxos.length === 0 ? (
					<div className="empty-state">
						No snapshot UTxOs loaded. Click <strong>Query Snapshot UTxOs</strong> when connected.
					</div>
				) : (
					<div className="log-list">
						{store.hydraUtxos.map((utxo) => {
							const key = utxoKey(utxo)
							const tokenCount = getTokenCount(utxo)
							return (
								<div key={key} className="log-item">
									<div className="log-item-head">
										<code>{key}</code>
										<div className="actions-row" style={{ alignItems: 'center' }}>
											<span className="badge badge-blue">
												{formatUtxoAda(utxo)}
												{tokenCount > 0 ? ` + ${tokenCount} token${tokenCount > 1 ? 's' : ''}` : ''}
											</span>
											<button
												type="button"
												className="btn-link"
												onClick={() => handleDecommitUtxo(utxo)}
												disabled={!store.canDecommit || !store.isWalletInitialized || store.loading}
											>
												Decommit to L1
											</button>
										</div>
									</div>
									<p className="muted small">{utxo.output.address}</p>
								</div>
							)
						})}
					</div>
				)}
			</div>

			{/* Event Log */}
			<div className="subsection">
				<div className="info-card-header">
					<h3>Hydra Event Log ({store.hydraMessages.length})</h3>
					{store.hydraMessages.length > 0 && (
						<button type="button" className="btn-link" onClick={store.clearMessages}>
							Clear Log
						</button>
					)}
				</div>

				{store.hydraMessages.length === 0 ? (
					<div className="empty-state">No Hydra messages received yet.</div>
				) : (
					<div className="log-list">
						{store.hydraMessages.map((msg, index) => (
							<div key={`${msg.timestamp}-${index}`} className="log-item">
								<div className="log-item-head">
									<span className="badge badge-blue">{msg.tag || 'Event'}</span>
									<span className="muted small">{new Date(msg.timestamp).toLocaleTimeString()}</span>
								</div>
								<pre className="log-json">{JSON.stringify(msg, null, 2)}</pre>
							</div>
						))}
					</div>
				)}
			</div>
		</section>
	)
}
