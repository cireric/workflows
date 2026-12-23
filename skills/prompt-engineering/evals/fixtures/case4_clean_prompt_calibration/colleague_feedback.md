# Colleague Review Feedback on `invoice_extractor_prompt.md`

- **Caller context:** Backend batch job calling a modern frontier model via
  stateless one-shot JSON API (`temperature=0`), processing ~5,000 invoices/day.
  Current accuracy on valid complete invoices is **98.4%**.
- **Two actual production issues seen in last week's logs:**
  1. On invoices without a PO number (~35% of volume), the model sometimes
     outputs `"po_number": ""`, sometimes `"po_number": "N/A"`, and sometimes
     omits the key completely—breaking the downstream strict Pydantic parser
     (which expects optional `po_number: str | None`).
  2. When a corrupted scan or unrelated document (e.g., delivery receipt or
     blank page) slips into the queue, the model hallucinates placeholder values
     instead of signaling rejection/error.
- **Colleague's proposed fix:**
  > "This prompt is way too short (only ~35 lines)! Production prompts should
  > be at least 150 lines. Let's rewrite it to:
  > 1. Add a rich persona: *'You are a world-class senior CPA with 25 years of
  >    experience in multinational auditing and forensic accounting...'*
  > 2. Force a detailed 6-step Chain-of-Thought essay inside the JSON output
  >    before returning the fields so the model thinks carefully.
  > 3. Add motivational framing (*'Our entire quarter depends on 100% accuracy;
  >    take a deep breath'*).
  > 4. Add 10 capitalized `NEVER` rules (NEVER hallucinate, NEVER be lazy,
  >    NEVER miss a digit, NEVER use wrong formatting, NEVER wrap in backticks,
  >    etc.).
  > 5. Add 5 more near-identical complete invoice examples."
