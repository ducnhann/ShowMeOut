# Retailer policy and channel exposure authority

For the agent/retailer MVP, the retailer continues to own checkout requirements and identity verification, while ShowMeOut owns channel exposure for its imported catalog. The portal writes through authenticated HTTP boundaries rather than sharing retailer database credentials or letting an agent invent checkout rules. This preserves the independent retailer contract at the cost of a bounded adapter/policy API; disabled exposure blocks new discovery and commerce while retaining owned reads, cancellation and recovery of effects already dispatched.

