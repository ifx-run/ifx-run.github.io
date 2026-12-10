/**
 * Built-in address labels for the Explorer (static; no runtime fetch).
 *
 * Sources (curated offline into this file):
 * - Native / loader programs (aligned with known-programs.ts)
 * - Common DEX / DeFi program ids
 * - Popular mints (Jupiter validated-tokens + well-known overrides)
 *
 * Display labels:
 * - Programs: name + \` Program\` suffix, no connector (Token Program, Jupiter v6 Program)
 * - Others: kind prefix with middle-dot (Token · … / Sysvar · … / Frame · …)
 * Instruction decoder names are separate.
 *
 * Priority when displaying: tx aliases > user global book > builtin > raw.
 */

const PROGRAM_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ['11111111111111111111111111111111', 'System'],
  ['ComputeBudget111111111111111111111111111111', 'Compute Budget'],
  ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'Token'],
  ['TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', 'Token-2022'],
  ['ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', 'Associated Token'],
  ['Stake11111111111111111111111111111111111111', 'Stake'],
  ['Vote111111111111111111111111111111111111111', 'Vote'],
  ['AddressLookupTab1e1111111111111111111111111', 'Address Lookup Table'],
  ['MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo'],
  ['Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', 'Memo (v1)'],
  ['BPFLoaderUpgradeab1e11111111111111111111111', 'BPF Upgradeable Loader'],
  ['LoaderV411111111111111111111111111111111111', 'Loader v4'],
  ['Config1111111111111111111111111111111111111', 'Config'],
  ['KeccakSecp256k11111111111111111111111111111', 'Secp256k1 SigVerify'],
  ['Ed25519SigVerify111111111111111111111111111', 'Ed25519 SigVerify'],
  ['ifxmwWVVZDmXN2DUVf7wtJYCXTRY4QsL5rzmNkXzxbj', 'Ifx'],
  ['ifxdR1RBRCsyXy7eRXGMxc2KEYWhoHSYvpP18yJ5vTc', 'Ifx (devnet)'],
  ['ifxLDKXy8Z5Hk4C9rDTnMStFXzRmpGQkGUCHfYWv5zD', 'Ifx (localnet)'],
  ['JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', 'Jupiter v6'],
  ['JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB', 'Jupiter v4'],
  ['DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M', 'Jupiter DCA'],
  ['jupoNjAxXgZ4rjzxzPMP4oxduvQsQtZzyknqvzYNrNu', 'Jupiter Limit Order'],
  ['PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu', 'Jupiter Perpetuals'],
  ['675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', 'Raydium AMM'],
  ['CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', 'Raydium CLMM'],
  ['CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', 'Raydium CPMM'],
  ['routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS', 'Raydium AMM Routing'],
  ['LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj', 'Raydium LaunchLab'],
  ['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', 'Orca Whirlpool'],
  ['9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP', 'Orca Token Swap V2'],
  ['DjVE6JNiYqPL2QXyCUUh8rNjHrbz9hXHNYt99MQ59qw1', 'Orca Token Swap'],
  ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', 'pump.fun'],
  ['pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', 'PumpSwap'],
  ['LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', 'Meteora DLMM'],
  ['cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG', 'Meteora DAMM v2'],
  ['Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB', 'Meteora Pools'],
  ['PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY', 'Phoenix'],
  ['opnbogWxpj5oZnAFST1sqA3d4P4LjLJgQzqRhQYqJhX', 'OpenBook v2'],
  ['srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX', 'OpenBook'],
  ['9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', 'Serum DEX v3'],
  ['MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD', 'Marinade Finance'],
  ['metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s', 'Metaplex Token Metadata'],
  ['BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752tsRHtK', 'Bubblegum'],
  ['cmtDvXumGCrqC1Age74AVPhSRVXJMd8PJS91L8KbNCK', 'Account Compression'],
  ['CoREENxT6tW1HoK8ypY1SxRMZTnVNjfoXqQknTfnuS4', 'MPL Core'],
  ['namesLPneVptA9Z5rqUDD9tMTWEJwofgaYwp8cawRkX', 'Name Service'],
  ['GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw', 'SPL Governance'],
  ['SMPLecH534NA9acpos4G6x7edDwFUx7mWqXk5nG7v9c', 'Squads v3'],
  ['SQDS4ep65TMND6bRNs2eXhJs8kAw2bq5kTdpPaothLm', 'Squads Multisig'],
  ['dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH', 'Drift Protocol'],
  ['T1pyyaTNZsKv2WcRAB8oVnk93mLJw2XzjtVYqCsaHqt', 'Tensor'],
  ['TSWAPaqyCSx2KABk68Shruf4rp7CxcNi8gDKf4AaUAQ', 'Tensor Swap'],
  ['noopb9bkMFvnzVUJbh9wmTv4tcvwUoVtggwQhQbNGvP', 'Noop'],
]

const MINT_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ['So11111111111111111111111111111111111111112', 'WSOL'],
  ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'USDC'],
  ['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'USDT'],
  ['2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', 'PYUSD'],
  ['USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', 'USDS'],
  ['HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBED1tv', 'EURC'],
  ['cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'cbBTC'],
  ['3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', 'WBTC'],
  ['7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', 'WETH'],
  ['6DNSN2BJsaPFdFFc1zP37kkeNe4Usc1Sqkzr9C9vPWcU', 'TBTC'],
  ['J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', 'jitoSOL'],
  ['mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', 'mSOL'],
  ['bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', 'bSOL'],
  ['5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm', 'INF'],
  ['jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v', 'JupSOL'],
  ['he1iusmfkpAdwvxLNGV8Y1iSbj4rUy6yMhEA3fotn9A', 'HSOL'],
  ['vSoLxydx6akxyMD9XEcPvGYNGq6Nn66oqVb3UkGkei7', 'VSOL'],
  ['LAinEtNLgpmCP9Rvsf5Hn8W6EhNiKLZQti1xfWMLy6X', 'LAINESOL'],
  ['CgnTSoL3DgY9SFHxcLj6CgCgKKoTBr6tp4CPAEWy25DE', 'CGNTSOL'],
  ['LSTxxxnJzKDFSLr4dUkPcmCf5VyryEqzPLz5j4bpxFp', 'LST'],
  ['HUBsveNpjo5pWqNkH57QzxjQASdTVXcSK7bVKTSZtcSX', 'HUBSOL'],
  ['7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj', 'STSOL'],
  ['7Q2afV64in6N6SeZsAAB81TJzwDoD6zpqmHkzi9Dcavn', 'JSOL'],
  ['GEJpt3Wjmr628FqXxTgxMce1pLntcPV4uFi8ksxMyPQh', 'DAOSOL'],
  ['gso1xA56hacfgTHTF4F7wN5r4jbnJsKh99vR595uybA', 'GSOL'],
  ['JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 'JUP'],
  ['4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', 'RAY'],
  ['orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE', 'ORCA'],
  ['MNDEFzGvMt87ueuHvVU9VcGrWDGbVuUzK3mBqJYdVh', 'MNDE'],
  ['jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', 'JTO'],
  ['HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', 'PYTH'],
  ['rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof', 'RENDER'],
  ['hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux', 'HNT'],
  ['mb1eu7TzEc71KxDpsmsKoucSSuuoGLv1drys1oP2jh6', 'MOBILE'],
  ['iotEVVZLEywoTn1QdwNPbs7atJiVt1bwWheTRvVqiBJ', 'IOT'],
  ['TNSRxcUxoT9xBG3de7PiJyTDYXRH3DhbfDhZoJcB3mz', 'TNSR'],
  ['BZLbGTNCSFfoth2GYDtwr7e4imWzpR5jqcUuGEwr646K', 'IO'],
  ['KMNo3nJsBXfcpJTVhZcLGFqbUDL3Hi2mEijHqLKQtcL', 'KMNO'],
  ['DriFtupJYLTosbwoN8koMbEYSx54aFBCki3Dcyaxbn2n', 'DRIFT'],
  ['MEFNBXixkEbait3xn9bkm8WsJzXtVsaJEn4c8Samtyg', 'ME'],
  ['85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ', 'W'],
  ['27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4', 'JLP'],
  ['DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'BONK'],
  ['EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', 'WIF'],
  ['7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', 'POPCAT'],
  ['MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5', 'MEW'],
  ['2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump', 'PNUT'],
  ['CzLSujWBLFsSjnCfkhj9mvdVaHLzwAAvELrbMhWpump', 'GOAT'],
  ['9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', 'FARTCOIN'],
  ['2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv', 'PENGU'],
  ['6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', 'TRUMP'],
  ['pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', 'PUMP'],
  ['ED5nyyWEzpPPiWimP8vYm7sD7TD3LAtpCqK4pump', 'MOODENG'],
  ['7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', 'SAMO'],
  ['ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82', 'BOME'],
  ['7BgBvyjrZX1YKz4oh9mjb8ZScatkkwb8DzFx7LoiVkM3', 'SLERF'],
  ['5z3EqYQo9HiCEs3R84RCDMu2n7anpDMxRhdK8PSWmrRC', 'PONKE'],
  ['WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk', 'WEN'],
  ['7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs', 'SILLY'],
  ['Fch1oixTPri8zxBnmdCEADoJW2toyFHxqDZacQkwdvSP', 'HARAMBE'],
  ['StepAscQoEioFxxWGnh2sLBDFp9d8rvKz2Yp39iDpyT', 'STEP'],
  ['ATLASXmbPQxBUYbxPsV97usA3fPQYEqzQBUHgiFCUsXx', 'ATLAS'],
  ['poLisWXnNRwC6oBu1vHiuKQzFjGL4XDSu4g9qjz9qVk', 'POLIS'],
  ['DUSTawucrTsGU8hcqRdHDCbuYhCPADMLM2VcCb8VnFnQ', 'DUST'],
  ['8HGyAAB1yoM1ttS7pXjHMa3dukTFGQggnFFH3hJZgzQh', 'COPE'],
  ['EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp', 'FIDA'],
  ['kinXdEcpDQeHPEuQnqmUgtYykqKGVFq6CeVX5iAHJq6', 'KIN'],
  ['MAPS41MDahZ9QdKXhVa4dWB9RuyfV4XqhyAZ8XcYepb', 'MAPS'],
  ['z3dn17yLaGMKffVogeFHQ9zWVcXgqgf3PQnDsNs2g6M', 'OXY'],
  ['PoRTjZMPXb9T7dyU7tpLEZRQj7e6ssfAE62j2oQuc6y', 'PORT'],
  ['xxxxa1sKNGwFtw2kFn8XauW9xq8hBZ5kVtcSesTT9fW', 'SLIM'],
  ['3bRTivrVsitbmCTGtqwp7hxXPsybkjn4XLNtPsHqa3zR', 'LIKE'],
  ['SHDWyBxihqiCj6YekG2GUr7wqKLeLAMK1gHZck9pL6y', 'SHDW'],
  ['7i5KKsX2weiTkry7jA4ZwSuXGhs5eJBEjY8vVxR4pfRx', 'GMT'],
  ['AFbX8oGjGpmVFywbVouvhQSRmiW2aR1mohfahi4Y2AdB', 'GST'],
  ['AURYydfxJib1ZkTir1Jn1J9ECYUtjb6rKQVmtYaixWPP', 'AURY'],
  ['PRSMNsEPqhGVCH1TtWiJqPjJyh2cKrLostPZTNy1o5x', 'PRISM'],
  ['BLZEEuZUBVqFhj8adcCFPJvPVCiCyVmh3hkJMrU8KuJA', 'BLZE'],
  ['7kbnvuGBxxj8AG9qp8Scn56muWGaRaFqxg1FsRp3PaFT', 'UXD'],
  ['Ea5SjE2Y6yvCeW5dYTn7PYMuW5ikXkvbGdcmSnXeaLjS', 'PAI'],
  ['CASHVDm2wsJXfhj6VWxb7GiMdoLc17Du7paH4bNr5woT', 'CASH'],
  ['4vMsoUT2BWatFweudnQM1xedRLfJgJ7hswhcpz4xgBTy', 'HONEY'],
  ['ZEUS1aR7aX8DFFJf5QjWj2ftDDdNTroMNGo8YoQm3Gq', 'ZEUS'],
  ['CLoUDKc4Ane7HeQcPpE3YHnznRxhMimJ4MyaUqyHFzAu', 'CLOUD'],
  ['ZEXy1pqteRu3n13kdyh4LwPQknkFk3GzmMYMuNadWPo', 'ZEX'],
  ['63LfDmNb3MQ8mw9MtZ2To9bEA2M71kZUUGq5tiJxcqj9', 'GIGA'],
  ['3S8qX1MsMqRbiwKg2cQyx7nis1oHMgaCuc9c4VfvVdPN', 'MOTHER'],
  ['6ogzHhzdrQr9Pgv6hZ2MNze7UrzBMAFyBBWUYp1Fhitx', 'RETARDIO'],
  ['nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7', 'NOS'],
  ['BNT4uhSStq1beFADv3cq4wQAVfWB392PjAaxTBpNeWxu', 'MEDIA'],
  ['NFTUkR4u7wKxy9QLaX2TGvd9oZSWoMo4jqSJqdMb7Nk', 'BLOCK'],
  ['DSXWF79VQ3RzFBB67WeNfCzfzAQq5X6m97zi85bq1TRx', 'WHALES'],
  ['5yxNbU8DgYJZNi3mPD9rs4XLh9ckXrhPjJ5VCujUWg5H', 'FRONK'],
  ['BWXrrYFhT7bMHmNBFoQFWdsSgA3yXoAnMhDK6Fn1eSEn', 'HADES'],
  ['Doggoyb1uHFJGFdHhJf8FKEBUMv58qo98CisWgeD7Ftk', 'DOGGO'],
  ['GPyzPHuFFGvN4yWWixt6TYUtDG49gfMdFFi2iniTmCkh', 'CHILI'],
  ['AZsHEMXd36Bj1EMNXhowJajpUXzrKcK57wW4ZGXVa7yR', 'GUAC'],
  ['5MAYDfq5yxtudAhtfyuMBuHZjgAbaS9tbEyEQYAhDS5y', 'ACS'],
  ['2VhjJ9WxaGC3EZFwJG9BDUs9KxKCAjQY4vgd1qxgYWVg', 'EUROE'],
  ['kiraZUmSnzgfVfhrdvNj6hxHFaPFTTUk8ioY98cbh6G', 'KIRA'],
  ['GDfnEsia2WLAW5t8yx2X5j2mkfA74i5kwGdDuZHt7XmG', 'CROWN'],
  ['5qKDWkBejLtRh1UGFV7e58QEkdn2fRyH5ehVXqUYujNW', 'SCOIN'],
  ['J9BcrQfX4p9D1bvLzRNCbMDv8f44a9LFdeqNE4Yk2WMD', 'ISC'],
  ['Fishy64jCaa3ooqXw7BHtKvYD8BTkSyAPh6RNE3xZpcN', 'FISHY'],
  ['BaoawH9p2J8yUK9r5YXQs3hQwmUJgscACjmTkh8rMwYL', 'ALL'],
  ['BqVHWpwUDgMik5gbTciFfozadpE2oZth5bxCDrgbDt52', 'OPOS'],
  ['AmgUMQeqW8H74trc8UkKjzZWtxBdpS496wh4GLy2mCpo', 'TOKE'],
  ['4F2yutcbkabE5MJoDvrDLa5U2re5HPABSCVKA7vqrKcH', 'REJECT'],
  ['31k88G5Mq7ptbRDf3AM13HAq6wRQHXHikR8hik7wPygk', 'GP'],
  ['5HsZR8eG7QpQcN8Mnp8oFdENRkJMP9ZkcKhPSCKTJSWh', 'MRC'],
  ['3acxNNmfdKKZj9i35P4VDBFm74Ufdt8ojKWceVGynwC5', 'GM'],
  ['H1G6sZ1WDoMmMCFqBKAbg9gkQPCo1sKQtaJWz9dHmqZr', 'SBONK'],
  ['F9CpWoyeBJfoRB8f2pBe2ZNPbPsEE76mWZWme3StsvHK', 'PEPE'],
  ['GtLBsmS6Z4FC9gmnCFS2ZzCKmb9vYL3kELnjVmxHurnh', 'ENG'],
  ['yso11zxLbHA3wBJ9HAtVu6wnesqz9A2qxnhxanasZ4N', 'YSOL'],
  ['DeoP2swMNa9d4SGcQkR82j4RYYeNhDjcTCwyzEhKwfAf', 'DEO'],
  ['FNMLmBPkhh7nBFyGHsdrmCuvgEf6ygpaVqFejimHEx9V', 'VBLSH'],
  ['CvB1ztJvpYQPvdPBePtRzjL4aQidjydtUz61NWgcgQtP', 'EPCT'],
  ['SCSuPPNUSypLBsV4darsrYNg4ANPgaGhKhsA3GmMyjz', 'SCS'],
  ['8Ki8DpuWNxu9VsS3kQbarsCWMcFGWkzzA8pUPto9zBd5', 'LOCKIN'],
  ['4YK1njyeCkBuXG6phNtidJWKCbBhB659iwGkUJx98P5Z', 'DOLAN'],
  ['TrumptpNNBEgVjDc8bnemRTNYZKhdsst9ujNAnTSHqp', 'MAGA'],
  ['3psH1Mj1f7yUfaD5gh6Zj7epE8hhrMkMETgv5TshQA4o', 'BODEN'],
  ['FU1q8vJpZNUrmqsciSjp8bAKKidGsLmouB8CBdf8TKQv', 'TREMP'],
  ['CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo', 'BERN'],
  ['HxRELUQfvvjToVbacjr9YECdfQMUqGgPYB68jVDYxkbr', 'NANA'],
  ['A53BzB7297SXdF6mguQQ8kzqjVYt8pUeHW5m1i8pD6hf', 'ANON'],
  ['94XduSfSnyas7jAEFSJSXiCi1xQ4mENWcii1aCvjVuqu', 'JIMMY'],
  ['9CPWiCFL11DWr92dsTrzLf5cKz6zKhLz3xzRcYCQ3Nd2', 'UPT'],
  ['Eh1fXbAipe4k7CYR9UMb2bbWmBcpU3HcyX3LWuRVFBLz', 'FM'],
  ['n54ZwXEcLnc3o7zK48nhrLV4KTU5wWD4iq7Gvdt5tik', 'PEEP'],
  ['FLUXBmPhT3Fd1EDVFdg46YREqHBeNypn1h4EbnTzWERX', 'FLUXB'],
  ['HhJpBhRRn4g56VsyLuT8DL5Bv31HkXqsrahTTUCZeZg4', '$MYRO'],
  ['to1yVXiNRMVVgS8i54Yjj3xB51MTorFrCMz7N8cirbK', 'TOLY'],
  ['DDti34vnkrCehR8fih6dTGpPuc3w8tL4XQ4QLQhc3xPa', 'LSD'],
  ['3dgCCb15HMQSA4Pn3Tfii5vRk7aRqTH95LJjxzsG2Mug', 'HXD'],
  ['65nTNuJGHme4PQvKQyJykKp1bJAkK4A8Q66sd2yBWugf', 'RBT'],
  ['HeqCcMjmuV5s25J49YiJyT6bD5qWLkP88YPajBySniaV', 'PONK'],
  ['2cpCdyVCpxzwYWFhFqgMJqxnMgEMDGohHUQuf4ppWuAH', 'TROG'],
  ['2x8o3hA5S5fBxCSE9hzVTf3RohcMWHqkDNKNEPuzprD5', 'STBOT'],
]

/** Cluster sysvar accounts (not programs / mints). */
const SYSVAR_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ['SysvarC1ock11111111111111111111111111111111', 'Clock'],
  ['SysvarRent111111111111111111111111111111111', 'Rent'],
  ['SysvarEpochSchedu1e111111111111111111111111', 'EpochSchedule'],
  ['Sysvar1nstructions1111111111111111111111111', 'Instructions'],
  ['SysvarS1otHashes111111111111111111111111111', 'SlotHashes'],
  ['SysvarS1otHistory11111111111111111111111111', 'SlotHistory'],
  ['SysvarStakeHistory1111111111111111111111111', 'StakeHistory'],
  ['SysvarEpochRewards1111111111111111111111111', 'EpochRewards'],
  ['SysvarLastRestartS1ot1111111111111111111111', 'LastRestartSlot'],
  ['SysvarRecentB1ockHashes11111111111111111111', 'RecentBlockhashes'],
  ['SysvarFees111111111111111111111111111111111', 'Fees'],
]

/**
 * Mainnet public Frames (ifx.run / frame-authority §6.0), order 0…2.
 * tapeLen = 1024.
 */
const FRAME_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ['Fr8dvcgrSYKjpvJd471hQD2QuEjF7656WiEuUSb54obu', '0'],
  ['FrWkfy4TGzjZPQqgWvZ8vH2xfGj4BP1RxXzZHXTaaoWY', '1'],
  ['FrX9mVQYAfwz7BPnKC9qoU1xpc9qcwLZYhaedxg4qTMR', '2'],
]

const PUBLIC_FRAME_SET: ReadonlySet<string> = new Set(
  FRAME_ENTRIES.map(([address]) => address),
)

/** True when `address` is one of the known mainnet public Frames. */
export function isBuiltinPublicFrame(address: string): boolean {
  return PUBLIC_FRAME_SET.has(address.trim())
}

function withKindPrefix(
  kind: 'Token' | 'Sysvar' | 'Frame',
  name: string,
): string {
  return `${kind} · ${name}`
}

function withProgramSuffix(name: string): string {
  return `${name} Program`
}

const BY_ADDRESS: ReadonlyMap<string, string> = new Map([
  ...PROGRAM_ENTRIES.map(
    ([address, name]) => [address, withProgramSuffix(name)] as const,
  ),
  ...MINT_ENTRIES.map(
    ([address, name]) => [address, withKindPrefix('Token', name)] as const,
  ),
  ...SYSVAR_ENTRIES.map(
    ([address, name]) =>
      [address, withKindPrefix('Sysvar', name)] as const,
  ),
  ...FRAME_ENTRIES.map(
    ([address, name]) => [address, withKindPrefix('Frame', name)] as const,
  ),
])

/** Snapshot map for merge into display aliases. */
export function getBuiltinAddressLabelMap(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [address, label] of BY_ADDRESS) out[address] = label
  return out
}

export function getBuiltinAddressLabel(address: string): string | null {
  const addr = address.trim()
  if (!addr) return null
  return BY_ADDRESS.get(addr) ?? null
}

export function isBuiltinAddressLabel(address: string): boolean {
  return getBuiltinAddressLabel(address) != null
}
