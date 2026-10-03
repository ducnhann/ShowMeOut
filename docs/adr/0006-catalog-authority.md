# Activate complete, ordered snapshots atomically

The initial saved mapping is intentionally limited to the declared `retailer-rest-v1` fields and VND. One source owns all catalog fields; complete traversal, source revisions and a catalog-generation fence govern activation. Invalid replacements retain the prior observation and expiry, absence deletes only after complete enumeration, and tombstoned identifiers cannot be silently reused. Additional source authority policies and validated rollback are later catalog work, not inferred from content hashes.
