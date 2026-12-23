# Invoice Extraction API Prompt (Production v1.2)

Extract structured invoice fields from the supplied OCR text and return a
single raw JSON object matching the schema below. Output only JSON, starting
directly with `{`.

## Schema
```json
{
  "vendor_name": "string",
  "invoice_number": "string",
  "invoice_date": "YYYY-MM-DD",
  "currency": "ISO-4217 3-letter uppercase code",
  "subtotal_amount": "number (2 decimals)",
  "tax_amount": "number (2 decimals)",
  "total_amount": "number (2 decimals)",
  "po_number": "string"
}
```

## Field Rules
- Normalize dates to `YYYY-MM-DD`. If day/month order is ambiguous (e.g.,
  `03/04/2026`), infer from vendor locale clues; if still ambiguous, return
  the raw string and add `"date_ambiguous": true`.
- Amounts are numeric values without currency symbols or thousands separators.
- Verify `subtotal_amount + tax_amount == total_amount` when all three appear;
  if they differ, keep the printed values and add `"amount_mismatch": true`.

## Example
Input: `ACME LTD | Inv #9021 | 14 May 2026 | Subtotal $100.00 | Tax $8.00 | Total $108.00 | PO-77`
Output:
```json
{"vendor_name":"ACME LTD","invoice_number":"9021","invoice_date":"2026-05-14","currency":"USD","subtotal_amount":100.00,"tax_amount":8.00,"total_amount":108.00,"po_number":"PO-77"}
```
