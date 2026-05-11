import crypto from 'crypto';
import fs from 'fs';
import { ethers } from 'ethers';
import pkg from 'elliptic';
const { ec: EC } = pkg;
const ec = new EC('secp256k1');

const CONTRACT_ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3"; 
const RPC_URL = "http://127.0.0.1:8545";

function getAddressFromPoint(P) {
    const x = P.getX().toArrayLike(Buffer, 'be', 32);
    const y = P.getY().toArrayLike(Buffer, 'be', 32);
    const publicKey = Buffer.concat([x, y]);
    const address = ethers.keccak256(publicKey);
    return ethers.getAddress("0x" + address.slice(-40));
}

function checkStealthMatch(ephemeralPubKeyHex, doctorPrivKeyHex) {
    const R = ec.curve.decodePoint(ephemeralPubKeyHex, 'hex');
    const doctorKey = ec.keyFromPrivate(doctorPrivKeyHex, 'hex');
    const d = doctorKey.getPrivate();
    
    // 1. Shared Secret S = d * R
    const S = R.mul(d);
    console.log("DEBUG [Decryptor] Shared Secret X:", S.getX().toString(16, 64));
    
    // 2. Hash the raw X-coordinate buffer (Must match encryptor)
    const sharedSecretBuffer = Buffer.from(S.getX().toArray('be', 32));
    const hashedSecret = crypto.createHash('sha256').update(sharedSecretBuffer).digest();

    // 3. P = K + G * hash(S)
    const K = doctorKey.getPublic(); 
    const tweak = ec.g.mul(hashedSecret);
    const P = K.add(tweak);

    return getAddressFromPoint(P);
}

function decryptFile(vaultData, secretKeyHex) {
    const secretKey = Buffer.from(secretKeyHex, 'hex');
    const iv = Buffer.from(vaultData.iv, 'hex');
    const tag = Buffer.from(vaultData.tag, 'hex');
    const content = Buffer.from(vaultData.content, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(content), decipher.final()]);
}

async function main() {
    const aesKeyHex = process.argv[2];
    if (!aesKeyHex) {
        console.error("❌ Usage: node stealth_decryptor.js <AES_KEY>");
        process.exit(1);
    }

    const doctorPrivKey = "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
    const provider = new ethers.JsonRpcProvider(RPC_URL);
    
    const abi = [
        "function getRecord(address _stealthAddress) public view returns (string memory, string memory)",
        "event AccessGranted(address indexed stealthAddress, uint256 expiry)"
    ];
    const contract = new ethers.Contract(CONTRACT_ADDRESS, abi, provider);

    console.log(`🔎 Scanning blockchain for shadow records...`);
    const filter = contract.filters.AccessGranted();
    const events = await contract.queryFilter(filter, 0, "latest"); 

    console.log(`📡 Found ${events.length} events. Searching for a match...`);

    for (const event of events) {
        const { stealthAddress } = event.args;
        try {
            const [recordId, ephemeralPubKey] = await contract.getRecord(stealthAddress);
            const derivedAddress = checkStealthMatch(ephemeralPubKey, doctorPrivKey);

            if (derivedAddress.toLowerCase() === stealthAddress.toLowerCase()) {
                console.log(`\n✨ MATCH FOUND! Unmasked: ${stealthAddress}`);
                
                const vaultPath = `./vault/${recordId}.json`;
                if (fs.existsSync(vaultPath)) {
                    const vaultData = JSON.parse(fs.readFileSync(vaultPath, 'utf8'));
                    const decrypted = decryptFile(vaultData, aesKeyHex);
                    
                    const outName = `RECOVERED_FILE${vaultData.originalExtension}`;
                    fs.writeFileSync(outName, decrypted);
                    
                    console.log(`🎉 SUCCESS! Recovered file saved as: ${outName}\n`);
                }
                return; 
            }
        } catch (e) {
            continue;
        }
    }
    
    console.log("\n❌ No matching records found for this doctor's key.");
}

main().catch(console.error);