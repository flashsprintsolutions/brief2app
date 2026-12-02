# Invoice Processor
A backend worker service that consumes `invoice.created` events, extracts line items from attached PDFs and writes them to the accounting database. No UI.
