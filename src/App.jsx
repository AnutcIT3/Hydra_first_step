import { useEffect, useState } from 'react'
import { appActions, useAppStore } from './stores/AppStore'
import WalletManager from './components/WalletManager'
import HydraConnection from './components/HydraConnection'
import TransactionBuilder from './components/TransactionBuilder'
import TokenManager from './components/TokenManager'
import hydraSdkLogo from './assets/hydra-sdk.png'
import './App.css'

const TABS = ['wallet', 'hydra', 'transactions', 'tokens']

function App() {
	const store = useAppStore()
	const [activeTab, setActiveTab] = useState('wallet')

	// Auto-refresh L1 balance every 30 seconds when wallet is initialized
	useEffect(() => {
		if (!store.isWalletInitialized) return

		const interval = setInterval(() => {
			void appActions.updateBalance()
		}, 30000)

		return () => clearInterval(interval)
	}, [store.isWalletInitialized])

	// Cleanly disconnect Hydra when the root app unmounts
	useEffect(() => {
		return () => {
			void appActions.disconnectHydra()
		}
	}, [])

	const headStatusClass =
		store.headStatus === 'open'
			? 'status-blue'
			: store.headStatus === 'initializing'
				? 'status-yellow'
				: store.isHydraConnected
					? 'status-green'
					: 'status-muted'

	return (
		<div className="app-shell">
			<header className="app-header">
				<div className="container header-inner">
					<img src={hydraSdkLogo} className="header-logo" alt="Hydra SDK logo" />
					<div>
						<h1>Hydra Wallet App</h1>
						<p className="muted">Cardano wallet application with Hydra Layer 2 integration (React + Vite)</p>
					</div>
				</div>
			</header>

			<main className="container app-main">
				{store.error && (
					<div className="error-banner" role="alert">
						<span>{store.error}</span>
						<button type="button" className="btn-close" onClick={store.clearError} aria-label="Dismiss error">
							x
						</button>
					</div>
				)}

				<div className="status-grid">
					<div className="status-card">
						<span className="status-label">Wallet Status</span>
						<strong className={store.isWalletInitialized ? 'status-green' : 'status-muted'}>
							{store.isWalletInitialized ? 'Connected' : 'Not Connected'}
						</strong>
					</div>

					<div className="status-card">
						<span className="status-label">Hydra Status</span>
						<strong className={headStatusClass}>{store.headStatus}</strong>
					</div>

					<div className="status-card">
						<span className="status-label">L1 Balance</span>
						<strong className="status-blue">{store.formattedBalance}</strong>
					</div>
				</div>

				<nav className="tabs" aria-label="Application sections">
					{TABS.map((tab) => (
						<button
							key={tab}
							type="button"
							className={`tab-btn ${activeTab === tab ? 'tab-active' : ''}`}
							onClick={() => setActiveTab(tab)}
						>
							{tab}
						</button>
					))}
				</nav>

				<div className="tab-content">
					{activeTab === 'wallet' && <WalletManager />}
					{activeTab === 'hydra' && <HydraConnection />}
					{activeTab === 'transactions' && <TransactionBuilder />}
					{activeTab === 'tokens' && <TokenManager />}
				</div>
			</main>
		</div>
	)
}

export default App
