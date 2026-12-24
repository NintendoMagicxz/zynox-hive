# ZynoX Wallet

Open `zynox_wallet.html` in a browser. No server needed.

## Hive tokens (off-chain, no real value)
- **910XMGCXZ** (Nintendia.ai token): every wallet starts with 910 910 910 plus a 99 999 million bonus (100 909 910 910 in total).
- **ZNX**: Hive points for quests and TimeGlass rewards.
- Ledger lives in the browser's localStorage as a SHA-256 hash chain; import checks the chain.

## Testnet wallet (Ethereum Sepolia only)
- Key is generated in the browser, encrypted with your password (keystore JSON) and kept in localStorage.
- Every send checks chain id 11155111, so it refuses mainnet.
- Get free test ETH from a Sepolia faucet.

**Never** commit private keys, keystores or seed phrases. `.gitignore` blocks the common file names.
