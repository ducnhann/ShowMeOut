import {loadSecretsKey} from './source-secrets.ts';

export function productionGate(env:NodeJS.ProcessEnv){
  if(env.APP_ENVIRONMENT!=='production')return [];
  const unmet=['production_readiness_review_not_passed'];
  try{loadSecretsKey(env)}catch{unmet.push('invalid_source_secrets_key')}
  if(env.MCP_COMMERCE_DEMO==='enabled'||env.UCP_COMMERCE_DEMO==='enabled')unmet.push('commerce_demo_enabled');
  if(!['false','0'].includes(env.ALLOW_LOCAL_SOURCES??'false'))unmet.push('local_sources_enabled');
  return unmet;
}
