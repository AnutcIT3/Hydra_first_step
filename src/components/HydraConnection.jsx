import { useState } from 'react'
import { useAppStore } from '../stores/AppStore'

export default function HydraConnection() {
	const store = useAppStore()
	const [url, setUrl] = useState('ws://localhost:4001')
	const [useHexcore, setUseHexcore] = useState(false)
	const [token, setToken] = useState('')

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

	const handleCloseHead = async () => {
		try {
			await store.closeHead()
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

	return (
		<section className="panel">
			<div className="panel-header">
				<div>
					<h2>Hydra Node Connection</h2>
					<p className="muted">Connect to a Hydra Head node via WebSocket or Hexcore connector.</p>
				</div>
				<span className={`badge ${store.isHydraConnected ? 'badge-green' : 'badge-gray'}`}>
					{store.isHydraConnected ? `Connected (${store.headStatus})` : 'Disconnected'}
				</span>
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
						className="btn btn-secondary"
						onClick={handleCloseHead}
						disabled={!store.canCloseHead}
					>
						Close Head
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

			{store.hydraUtxos.length > 0 && (
				<div className="subsection">
					<h3>Snapshot UTxOs ({store.hydraUtxos.length})</h3>
					<div className="log-list">
						{store.hydraUtxos.map((utxo) => {
							const key = `${utxo.input.txHash}#${utxo.input.outputIndex}`
							return (
								<div key={key} className="log-item">
									<div className="log-item-head">
										<code>{key}</code>
									</div>
									<p className="muted small">{utxo.output.address}</p>
								</div>
							)
						})}
					</div>
				</div>
			)}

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
