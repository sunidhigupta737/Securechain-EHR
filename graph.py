import pandas as pd
import matplotlib.pyplot as plt

# 1. Load the data
df = pd.read_csv("benchmark_results.csv")

# Filter out any failed transactions (though yours were 100% successful!)
df = df[df["status"] == "Success"]

# 2. Setup the IEEE-style plot
plt.figure(figsize=(8, 5), dpi=300) # High DPI for academic publishing
plt.style.use('seaborn-v0_8-whitegrid')

# 3. Create a scatter plot for Latency
plt.scatter(df["tx_id"], df["latency_ms"], color='#2980b9', alpha=0.7, edgecolors='black', s=40, label='Transaction Latency')

# 4. Add a trendline / average line
avg_latency = df["latency_ms"].mean()
plt.axhline(y=avg_latency, color='#e74c3c', linestyle='--', linewidth=2, label=f'Average Latency ({avg_latency:.1f} ms)')

# 5. Label everything perfectly (Reviewer explicitly asked for this!)
plt.title("System Scalability: End-to-End Authorization Latency", fontsize=14, fontweight='bold')
plt.xlabel("Concurrent Transaction ID", fontsize=12)
plt.ylabel("Latency (milliseconds)", fontsize=12)
plt.ylim(0, 1000) # Sets a clean Y-axis boundary

# 6. Add grid and legend
plt.grid(True, linestyle=':', alpha=0.6)
plt.legend(loc='upper right', frameon=True, shadow=True)

# 7. Save as a high-res PNG
plt.tight_layout()
plt.savefig("latency_graph.png", format='png', dpi=300)
print("✅ Graph generated successfully as 'latency_graph.png'")