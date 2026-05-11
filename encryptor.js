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

function generateStealthData(doctorSpendingPubKey, doctorViewingPubKey) {
    const K_point = ec.curve.decodePoint(doctorSpendingPubKey, 'hex');
    const V_point = ec.curve.decodePoint(doctorViewingPubKey, 'hex');

    const ephemeralKey = ec.genKeyPair();
    const r = ephemeralKey.getPrivate(); 
    const R = ephemeralKey.getPublic().encode('hex', true); 

    // 1. Shared Secret S = r * V
    const S = V_point.mul(r); 
    console.log("DEBUG [Encryptor] Shared Secret X:", S.getX().toString(16, 64));
    
    // 2. Hash the raw X-coordinate buffer (32 bytes)
    const sharedSecretBuffer = Buffer.from(S.getX().toArray('be', 32));
    const hashedSecret = crypto.createHash('sha256').update(sharedSecretBuffer).digest();

    // 3. P = K + G * hash(S)
    const tweak = ec.g.mul(hashedSecret);
    const P = K_point.add(tweak);

    return { stealthAddress: getAddressFromPoint(P), ephemeralPubKey: R };
}

function encryptFile(buffer, secretKey) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', secretKey, iv);
    const content = Buffer.concat([cipher.update(buffer), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
        iv: iv.toString('hex'),
        content: content.toString('hex'),
        tag: tag.toString('hex')
    };
}

async function main() {
//     const testPriv = "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
// const autoPubKey = ec.keyFromPrivate(testPriv, 'hex').getPublic().encode('hex', false);
// console.log("CORRECT PUB KEY FOR THIS SESSION:", autoPubKey);
    const provider = new ethers.JsonRpcProvider(RPC_URL);
    console.log("Current Block Number:", await provider.getBlockNumber());

    const fileName = process.argv[2];
    const durationInput = process.argv[3] || '1m';

    if (!fileName || !fs.existsSync(fileName)) {
        console.error("❌ Error: File not found.");
        process.exit(1);
    }

    const timeMap = { '1w': 604800, '1m': 2592000, '6m': 15552000 };
    const seconds = timeMap[durationInput] || 2592000;

const docPubKey = "04ba5734d8f7091719471e7f7ed6b9df170dc70cc661ca05e688601ad984f068b0d67351e5f06073092499336ab0839ef8a521afd334e53807205fa2f08eec74f4";
    console.log(`👤 Generating Stealth Address...`);
    const { stealthAddress, ephemeralPubKey } = generateStealthData(docPubKey, docPubKey);
    console.log(`✅ Shadow Address: ${stealthAddress}`);

    console.log(`🔒 Encrypting ${fileName}...`);
    const fileBuffer = fs.readFileSync(fileName);
    const secretKey = crypto.randomBytes(32);
    const encryptedData = encryptFile(fileBuffer, secretKey);
    
    encryptedData.originalExtension = `.${fileName.split('.').pop()}`;
    const recordId = crypto.createHash('sha256').update(encryptedData.content).digest('hex');
    
    if (!fs.existsSync('./vault')) fs.mkdirSync('./vault');
    fs.writeFileSync(`./vault/${recordId}.json`, JSON.stringify(encryptedData));

    console.log(`🔗 Logging to Blockchain...`);
    try {
        const signer = await provider.getSigner(0);
        const abi = ["function grantAccess(address _stealthAddress, string _recordId, string _wrappedKey, uint256 _duration)"];
        const contract = new ethers.Contract(CONTRACT_ADDRESS, abi, signer);

        const tx = await contract.grantAccess(stealthAddress, recordId, ephemeralPubKey, seconds);
        await tx.wait();

        console.log("\n--- SUCCESS ---");
        console.log(`🔑 AES SECRET KEY: ${secretKey.toString('hex')}`);
        console.log(`📡 EPHEMERAL PK: ${ephemeralPubKey}`);
        console.log(`📝 TX HASH: ${tx.hash}\n`);
    } catch (e) {
        console.error("❌ Blockchain Error:", e.message);
    }
}

main().catch(console.error);