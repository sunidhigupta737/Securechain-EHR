import pkg from "hardhat";
const { ethers } = pkg;

async function main() {
  console.log("Deploying HealthAccess contract...");
  
  // Get the compiled contract
  const HealthAccess = await ethers.getContractFactory("HealthAccess");
  
  // Deploy it to the local node
  const healthAccess = await HealthAccess.deploy();

  // Wait for the deployment to complete (handles both ethers v5 and v6 syntax)
  if (healthAccess.waitForDeployment) {
    await healthAccess.waitForDeployment();
  } else if (healthAccess.deployed) {
    await healthAccess.deployed();
  }

  // Fetch the deployed address
  const address = healthAccess.target || healthAccess.address;

  console.log(`✅ HealthAccess Contract Deployed to: ${address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});