# [PSA] AeroDisk Pro X4 2TB Quietly Switched to QLC on Rev B Units?

*Posted: July 2026 | Hardware enthusiast forum thread (with controller readouts & photos)*

Bought two AeroDisk Pro X4 2TB drives from the same major online retailer in June 2026 to match the one I bought in mid-2024. Same retail box, same model number (`ADX4-2T0`), same product listing URL.

Out of curiosity I ran a flash-ID utility and a full-drive sequential write test before putting them into my NAS:

- **2024 unit (`Rev A`, FW `2.1.04`, bought May 2024):** InnoGrit-class controller, 176-layer **TLC** NAND. Post-SLC sustained write: **~1,915 MB/s** after 218 GB.
- **2026 unit #1 (`Rev B`, FW `3.0.11`, bought June 2026):** Different DRAM-less controller, 162-layer **QLC** NAND. Post-SLC sustained write dropped to **~145 MB/s** after ~180 GB.
- **2026 unit #2 (`Rev B`, FW `3.0.11`, bought June 2026):** Identical QLC hardware, sustained write **~150 MB/s**.

Also noticed why the Amazon listing still shows 4.6/5 across 4,820 reviews: the listing merges the 500GB/1TB/2TB/4TB variants together, keeps all 2024 Rev A reviews active, and a noticeable share of recent 5-star reviews carry the "Vine Voice" badge. If you sort by *Most Recent* and filter out Vine reviews, three buyers in May–June 2026 reported heavy slowdowns on sustained video imports.

*(Reply from another member, July 2026: "Confirmed on a EU batch bought in May 2026—same FW `3.0.11` QLC NAND. My friend's older stock from a local distributor was still TLC though, so older Rev A stock appears to be mixed in the channel.")*
