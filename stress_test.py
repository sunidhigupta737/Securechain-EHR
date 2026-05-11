import time
import csv
import random
from web3 import Web3
from concurrent.futures import ThreadPoolExecutor, as_completed
import threading

# --- CONFIGURATION ---
RPC_URL = "http://127.0.0.1:8545"
CONTRACT_ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3" # Verify this matches your deployment!
TOTAL_TRANSACTIONS = 100 
MAX_WORKERS = 20 # Using 20 threads to match Hardhat's 20 default accounts

ABI = [
    {
        "inputs": [
            {"internalType": "address", "name": "_stealthAddress", "type": "address"},
            {"internalType": "string", "name": "_recordId", "type": "string"},
            {"internalType": "string", "name": "_wrappedKey", "type": "string"},
            {"internalType": "uint256", "name": "_duration", "type": "uint256"}
        ],
        "name": "grantAccess",
        "outputs": [],
        "stateMutability": "nonpayable",
        "type": "function"
    }
]

w3 = Web3(Web3.HTTPProvider(RPC_URL))

if not w3.is_connected():
    print("❌ Failed to connect to Hardhat node.")
    exit()

contract = w3.eth.contract(address=CONTRACT_ADDRESS, abi=ABI)

# Grab all 20 default Hardhat accounts
accounts = w3.eth.accounts[:20]
# Track nonces securely across threads
nonce_tracker = {acc: w3.eth.get_transaction_count(acc) for acc in accounts}
nonce_lock = threading.Lock()

print(f"✅ Connected. Stress testing {TOTAL_TRANSACTIONS} txs across {len(accounts)} simulated doctors...")

def simulate_access_grant(tx_index):
    # Round-robin assign an account to this transaction
    account = accounts[tx_index % len(accounts)]
    
    # Safely fetch and increment the nonce for this specific account
    with nonce_lock:
        nonce = nonce_tracker[account]
        nonce_tracker[account] += 1

    dummy_stealth = accounts[random.randint(0, 19)] 
    dummy_record = f"RECORD_HASH_{tx_index}"
    dummy_ephemeral = "04ba5734d8f7091719471e7f7ed6b9df170dc70cc661ca05e688601ad984f068b0d6"
    
    tx = contract.functions.grantAccess(
        dummy_stealth, dummy_record, dummy_ephemeral, 2592000
    ).build_transaction({
        'from': account,
        'nonce': nonce,
        'gasPrice': w3.eth.gas_price
    })
    
    start_time = time.time()
    try:
        tx_hash = w3.eth.send_transaction(tx)
        receipt = w3.eth.wait_for_transaction_receipt(tx_hash)
        end_time = time.time()
        
        return {
            "tx_id": tx_index,
            "latency_ms": round((end_time - start_time) * 1000, 2),
            "gas_used": receipt.gasUsed,
            "status": "Success"
        }
    except Exception as e:
        return {
            "tx_id": tx_index,
            "latency_ms": 0,
            "gas_used": 0,
            "status": f"Failed: {str(e)}"
        }

results = []
with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
    futures = [executor.submit(simulate_access_grant, i) for i in range(TOTAL_TRANSACTIONS)]
    for future in as_completed(futures):
        result = future.result()
        results.append(result)
        print(f"Tx {result['tx_id']} | Status: {result['status']} | Latency: {result['latency_ms']}ms | Gas: {result['gas_used']}")

csv_filename = "benchmark_results.csv"
with open(csv_filename, mode='w', newline='') as file:
    writer = csv.DictWriter(file, fieldnames=["tx_id", "latency_ms", "gas_used", "status"])
    writer.writeheader()
    writer.writerows(results)

print(f"\n📊 Complete! Data exported to {csv_filename}")