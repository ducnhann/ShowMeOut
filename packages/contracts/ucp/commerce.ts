import type { Ajv2020 } from 'ajv/dist/2020.js';

export const commerceCapabilities = ['dev.ucp.shopping.cart', 'dev.ucp.shopping.checkout', 'dev.ucp.shopping.discount'];
const root = 'https://ucp.dev/schemas/shopping/';

// Project the locked ucp_request annotations, including referenced nested types.
export function requestSchema(ajv: Ajv2020, kind: 'cart' | 'checkout', action: 'create' | 'update' | 'complete', discount: boolean) {
  const project = (raw: any, base: string, closed = true): any => {
    if (raw.$ref) {
      const resolved = new URL(raw.$ref, base).href;
      const schema = ajv.getSchema(resolved)?.schema;
      if (!schema || typeof schema !== 'object') throw new Error(`Missing locked schema: ${resolved}`);
      return project(schema, resolved, closed);
    }
    const result: any = {};
    for (const [key, value] of Object.entries(raw)) {
      if (['$id', '$schema', '$defs', 'ucp_request', 'properties', 'required'].includes(key)) continue;
      result[key] = ['items', 'additionalProperties', 'propertyNames', 'not', 'if', 'then', 'else'].includes(key) && value && typeof value === 'object'
        ? project(value, base, !['not','if','then','else'].includes(key)) : ['allOf','anyOf','oneOf'].includes(key) ? (value as any[]).map(entry => project(entry, base, false)) : value;
    }
    if (raw.properties) {
      result.properties = {}; result.required = []; result.additionalProperties = raw.additionalProperties ?? (closed && !raw.allOf ? false : true);
      for (const [key, value] of Object.entries(raw.properties) as [string, any][]) {
        const rule = typeof value.ucp_request === 'object' ? value.ucp_request[action] : value.ucp_request;
        if (rule === 'omit') continue;
        result.properties[key] = project(value, base);
        if (rule === 'required' || (!rule && raw.required?.includes(key))) result.required.push(key);
      }
    }
    if (closed && raw.allOf) result.unevaluatedProperties = false;
    return result;
  };
  const schema = project(ajv.getSchema(`${root}${kind}.json`)!.schema, `${root}${kind}.json`);
  schema.additionalProperties = false;
  if (kind === 'checkout' && action === 'create') {
    schema.properties.cart_id = { type: 'string', format: 'uuid' };
    // ShowMeOut extension: check out one seller's lines of a multi-seller cart (the bill is split per seller).
    schema.properties.seller_id = { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,63}$' };
  }
  if (discount && action !== 'complete') {
    schema.properties.discounts = project(ajv.getSchema(`${root}discount.json#/$defs/discounts_object`)!.schema, `${root}discount.json`);
  }
  return schema;
}

export function commerceResponseValidator(ajv: Ajv2020, kind: 'cart' | 'checkout', discount: boolean) {
  return ajv.getSchema(discount ? `${root}discount.json#/$defs/dev.ucp.shopping.${kind}` : `${root}${kind}.json`)!;
}
