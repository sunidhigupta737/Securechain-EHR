import crypto from 'crypto';
import fs from 'fs';
import { ethers } from 'ethers';

// ==========================================
// 1. DECRYPTION LOGIC
// ==========================================
const decryptFile = (vaultData, secretKey) => {
    // Convert hex strings back to buffers
    const ivBuffer = Buffer.from(vaultData.iv, 'hex');
    const tagBuffer = Buffer.from(vaultData.tag, 'hex');
    const contentBuffer = Buffer.from(vaultData.content, 'hex');

    const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey, ivBuffer);
    decipher.setAuthTag(tagBuffer); // This checks if the file was tampered with!

    // Put the scrambled 1s and 0s back in the right order
    const decryptedData = Buffer.concat([
        decipher.update(contentBuffer), 
        decipher.final()
    ]);
    
    return decryptedData;
};

// ==========================================
// 2. MAIN EXECUTION FLOW
// ==========================================
async function main() {
    // We pass the secret key from the terminal!
    const secretKeyHex = process.argv[2];

    if (!secretKeyHex) {
        console.error("❌ Error: You must provide the decryption key!");
        console.error("Usage: node decryptor.js <YOUR_SECRET_KEY>");
        process.exit(1);
    }

    const secretKey = Buffer.from(secretKeyHex, 'hex');

    // Account #1: The Doctor's Stealth Wallet
    const doctorStealthWallet = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; 
    
const CONTRACT_ADDRESS = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";

    console.log("🔗 Asking the Blockchain for access rights...");

    try {
        // Connect to the local Node and Smart Contract
        const contractJSON = JSON.parse(fs.readFileSync("./artifacts/contracts/HealthAccess.sol/HealthAccess.json", "utf8"));
        const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");
        
        // We use Account #1 (The Doctor) to make the request
        const doctorSigner = await provider.getSigner(1); 
        const healthContract = new ethers.Contract(CONTRACT_ADDRESS, contractJSON.abi, doctorSigner);

        // Call your specific Solidity function: getRecord()
        const authorizedRecordId = await healthContract.getRecord(doctorStealthWallet);

        if (!authorizedRecordId) {
            console.error("⛔ Access Denied: The blockchain says this doctor has no records assigned!");
            process.exit(1);
        }

        console.log(`✅ Blockchain verified! Doctor is authorized to view Record: [${authorizedRecordId.substring(0, 15)}...]`);

        // Look for the file in the vault using the ID from the blockchain
        const vaultPath = `./vault/${authorizedRecordId}.json`;
        
        if (!fs.existsSync(vaultPath)) {
            console.error(`❌ Error: Authorized record found on-chain, but the physical file is missing from the vault!`);
            process.exit(1);
        }

        console.log("📂 Retrieving locked data from the vault...");
        const vaultData = JSON.parse(fs.readFileSync(vaultPath, 'utf8'));

        console.log("🔓 Decrypting file...");
        const decryptedBuffer = decryptFile(vaultData, secretKey);

        // Put the file back together using the original extension we saved!
        const finalFileName = `UNLOCKED_RECORD${vaultData.originalExtension}`;
        fs.writeFileSync(finalFileName, decryptedBuffer);

        console.log(`🎉 SUCCESS! The file has been fully decrypted and saved as: ${finalFileName}`);

    } catch (error) {
        // If the wrong key is used, AES-GCM will throw an error here
        if (error.message.includes("Unsupported state") || error.message.includes("bad decrypt")) {
            console.error("❌ CRITICAL ERROR: Decryption failed. Did you use the wrong key or was the file tampered with?");
        } else {
            console.error("❌ An error occurred:", error);
        }
    }
}

main();