import express from 'express';
import multer from 'multer';
import cors from 'cors';
import crypto from 'crypto';
import fs from 'fs';
import { ethers } from 'ethers';
import pkg from 'elliptic';

const { ec: EC } = pkg;
const ec = new EC('secp256k1');

const app = express();
app.use(cors());
app.use(express.static('public'));
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });

// --- SMART CONTRACT CONSTANTS ---
const CONTRACT_ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const RPC_URL = "http://127.0.0.1:8545";
const docPubKey = "04ba5734d8f7091719471e7f7ed6b9df170dc70cc661ca05e688601ad984f068b0d67351e5f06073092499336ab0839ef8a521afd334e53807205fa2f08eec74f4";
const docPrivKey = "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

// --- SIMULATED HOSPITAL DATABASE (WEB2 LAYER) ---
// In a real app, this is MongoDB or PostgreSQL
const db = {
    patients: [{ id: "patient1", name: "John Doe" }],
    records: [], // Stores: { recordId, patientId, fileName, aesKey (hidden until approved) }
    requests: [] // Stores: { reqId, doctorId, patientId, recordId, status, aesKey }
};

// --- CRYPTO HELPER FUNCTIONS (WEB3 LAYER) ---
function getAddressFromPoint(P) {
    const x = P.getX().toArrayLike(Buffer, 'be', 32);
    const y = P.getY().toArrayLike(Buffer, 'be', 32);
    return ethers.getAddress("0x" + ethers.keccak256(Buffer.concat([x, y])).slice(-40));
}

function generateStealthData(doctorSpendingPubKey, doctorViewingPubKey) {
    const K_point = ec.curve.decodePoint(doctorSpendingPubKey, 'hex');
    const V_point = ec.curve.decodePoint(doctorViewingPubKey, 'hex');
    const ephemeralKey = ec.genKeyPair();
    const r = ephemeralKey.getPrivate(); 
    const R = ephemeralKey.getPublic().encode('hex', true); 
    const S = V_point.mul(r); 
    const hashedSecret = crypto.createHash('sha256').update(Buffer.from(S.getX().toArray('be', 32))).digest();
    const tweak = ec.g.mul(hashedSecret);
    return { stealthAddress: getAddressFromPoint(K_point.add(tweak)), ephemeralPubKey: R };
}

function encryptFile(buffer, secretKey) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', secretKey, iv);
    return {
        iv: iv.toString('hex'),
        content: Buffer.concat([cipher.update(buffer), cipher.final()]).toString('hex'),
        tag: cipher.getAuthTag().toString('hex')
    };
}

function decryptFile(vaultData, secretKeyHex) {
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(secretKeyHex, 'hex'), Buffer.from(vaultData.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(vaultData.tag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(vaultData.content, 'hex')), decipher.final()]);
}

// ==========================================
// API ENDPOINTS
// ==========================================

// 1. PATIENT: Upload and Secure Record
app.post('/api/upload', upload.single('medicalDocument'), async (req, res) => {
    try {
        const { stealthAddress, ephemeralPubKey } = generateStealthData(docPubKey, docPubKey);
        const secretKey = crypto.randomBytes(32);
        const encryptedData = encryptFile(req.file.buffer, secretKey);
        encryptedData.originalExtension = `.${req.file.originalname.split('.').pop()}`;
        const recordId = crypto.createHash('sha256').update(encryptedData.content).digest('hex');

        if (!fs.existsSync('./vault')) fs.mkdirSync('./vault');
        fs.writeFileSync(`./vault/${recordId}.json`, JSON.stringify(encryptedData));

        const provider = new ethers.JsonRpcProvider(RPC_URL);
        const signer = await provider.getSigner(0);
        const contract = new ethers.Contract(CONTRACT_ADDRESS, ["function grantAccess(address, string, string, uint256)"], signer);
        await (await contract.grantAccess(stealthAddress, recordId, ephemeralPubKey, 2592000)).wait();

        // Save Web2 Reference (Notice the AES key is kept safely here)
        db.records.push({ recordId, patientId: "patient1", fileName: req.file.originalname, aesKey: secretKey.toString('hex') });

        res.json({ success: true, stealthAddress });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

// 2. DOCTOR: Get Hospital Directory
app.get('/api/directory', (req, res) => {
    // Returns list of records but hides the AES keys
    const safeRecords = db.records.map(r => ({ recordId: r.recordId, patientId: r.patientId, fileName: r.fileName }));
    res.json({ success: true, directory: safeRecords });
});

// 3. DOCTOR: Request Access
app.post('/api/request', (req, res) => {
    const { recordId } = req.body;
    const reqId = "REQ_" + Math.floor(Math.random() * 10000);
    db.requests.push({ reqId, doctorId: "doctor1", patientId: "patient1", recordId, status: "pending", aesKey: null });
    res.json({ success: true });
});

// 4. PATIENT: Get Pending Requests
app.get('/api/pending_requests', (req, res) => {
    const pending = db.requests.filter(r => r.status === "pending");
    res.json({ success: true, requests: pending });
});

// 5. PATIENT: Approve Request
app.post('/api/approve', (req, res) => {
    const { reqId } = req.body;
    const request = db.requests.find(r => r.reqId === reqId);
    if(request) {
        request.status = "approved";
        // Patient "transfers" the AES key to the approved request securely
        const record = db.records.find(r => r.recordId === request.recordId);
        request.aesKey = record.aesKey; 
        res.json({ success: true });
    } else { res.status(400).json({ success: false }); }
});

// 6. DOCTOR: Get Approved Records & Auto-Decrypt
app.get('/api/approved_records', async (req, res) => {
    const approved = db.requests.filter(r => r.status === "approved" && r.doctorId === "doctor1");
    res.json({ success: true, approved });
});

app.post('/api/auto_decrypt', async (req, res) => {
    try {
        const { recordId, aesKey } = req.body;
        const vaultData = JSON.parse(fs.readFileSync(`./vault/${recordId}.json`, 'utf8'));
        const decrypted = decryptFile(vaultData, aesKey);
        
        if (!fs.existsSync('./public/recovered')) fs.mkdirSync('./public/recovered');
        const outName = `DECRYPTED_${recordId.slice(0,6)}${vaultData.originalExtension}`;
        fs.writeFileSync(`./public/recovered/${outName}`, decrypted);
        
        res.json({ success: true, downloadUrl: `/recovered/${outName}` });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

const PORT = 3000;
app.listen(PORT, () => console.log(`🚀 Hybrid Server running at http://localhost:${PORT}`));