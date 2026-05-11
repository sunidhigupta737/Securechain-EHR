// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

contract HealthAccess {
    struct AccessGrant {
        string encryptedRecordId; // The IPFS/Vault Hash
        string wrappedKey;        // The AES key encrypted for the recipient
        uint256 expiry;           // Time-limited access (Unix timestamp)
        bool isActive;
    }

    // Mapping: Stealth Address => Access Details
    mapping(address => AccessGrant) private authorizations;

    event AccessGranted(address indexed stealthAddress, uint256 expiry);
    event AccessRevoked(address indexed stealthAddress);

    // Grant access with a dynamic duration (in seconds)
    function grantAccess(
        address _stealthAddress, 
        string memory _recordId, 
        string memory _wrappedKey, 
        uint256 _duration
    ) public {
        authorizations[_stealthAddress] = AccessGrant({
            encryptedRecordId: _recordId,
            wrappedKey: _wrappedKey,
            expiry: block.timestamp + _duration,
            isActive: true
        });

        emit AccessGranted(_stealthAddress, block.timestamp + _duration);
    }

    // The Doctor checks this. If time is up, it returns empty data.
    function getRecord(address _stealthAddress) public view returns (string memory, string memory) {
        AccessGrant memory grant = authorizations[_stealthAddress];
        
        // Dynamic Check: Is it active AND is the time not expired?
        if (grant.isActive && block.timestamp <= grant.expiry) {
            return (grant.encryptedRecordId, grant.wrappedKey);
        }
        
        revert("Access expired or unauthorized");
    }
}