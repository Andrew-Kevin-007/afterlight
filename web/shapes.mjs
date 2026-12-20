// Shared Tier B data shapes (docs/superpowers/specs/2026-12-20-tier-b.md).
// Tracks import only this file from each other's work and code against these
// typedefs, never against another track's module.

/** @typedef {'public'|'test'} Network */
/** @typedef {'info'|'medium'|'high'|'critical'} Severity */

/** Saved account baseline. Settings only: no balances, no amounts.
 * @typedef {object} Baseline
 * @property {'afterlight-baseline'} format
 * @property {2} version
 * @property {string} address
 * @property {Network} network
 * @property {number} ledger
 * @property {string} observed ISO
 * @property {Array<{key:string,type:'ed25519_public_key',weight:number}>} keys Active weights, as review() gives.
 * @property {number} other
 * @property {{low_threshold:number,med_threshold:number,high_threshold:number}} limits
 * @property {Array<{type:'sha256_hash'|'preauth_tx'|'ed25519_signed_payload',key:string,weight:number}>} special
 * @property {{auth_required:boolean,auth_revocable:boolean,auth_immutable:boolean,auth_clawback_enabled:boolean}} flags
 * @property {string|null} homeDomain
 * @property {number} sponsoring
 * @property {number} sponsored
 * @property {Array<{kind:'credit'|'pool',code:string|null,issuer:string|null,pool:string|null,
 *   authorized:boolean,maintain:boolean,clawback:boolean}>} assets Trustline identities and flags only.
 */

/** @typedef {{code:string,severity:Severity,text:string,subject?:string,before?:unknown,after?:unknown}} DriftAlert */
/** @typedef {object} DriftReport
 * @property {'afterlight-drift'} format
 * @property {1} version
 * @property {string} address
 * @property {Network} network
 * @property {{ledger:number,observed:string,version:1|2}} baseline
 * @property {{ledger:number,observed:string}} current
 * @property {Severity|null} severity Worst alert, null when none.
 * @property {DriftAlert[]} alerts Most severe first.
 */

/** A signer's proof of control.
 * @typedef {object} Attestation
 * @property {'afterlight-attestation'} format
 * @property {1} version
 * @property {string} account
 * @property {string} signer
 * @property {Network} network
 * @property {string} issued ISO, millisecond precision, from the challenge
 * @property {string} nonce 64 lowercase hex
 * @property {string} signature base64 of 64 bytes
 * @property {string} received ISO, set by this device
 * @property {'local'|'imported'} origin
 */
/** @typedef {{signer:string,weight:number,status:'fresh'|'stale'|'missing'|'claimed',issued:string|null,
 *   ageDays:number|null,origin:'local'|'imported'|null}} Freshness */

/** Organisation summary. Labels stay on the device.
 * @typedef {object} OrgSummary
 * @property {number[]} loss Failure domains for losing keys, ordered like assess(snapshot).signers.
 * @property {number[]} theft The same for stealing keys (backup locations included).
 * @property {string[]} unmapped Active keys with no holder.
 * @property {string[]} departedActive Active keys held by departed people.
 * @property {OrgScenario[]} scenarios
 */
/** @typedef {{id:string,kind:'departed'|'stale',keys:string[],team:{low:boolean,payments:boolean,changes:boolean},
 *   alone:{payments:boolean,changes:boolean}}} OrgScenario */

/** @typedef {{id:string,label:string,weight:number,earned:number,status:'met'|'partial'|'missing'|'not-provided',
 *   why:string,source:'chain'|'compiler'|'drill-log'|'attestation'|'self-reported'}} Criterion */
/** @typedef {{rubric:'readiness-v1',score:number,max:100,criteria:Criterion[],disclaimer:string}} Readiness */
/** @typedef {{format:'afterlight-evidence',version:1,generated:string,account:string|null,network:Network,ledger:number,
 *   sections:object,readiness:Readiness,labels:string[],disclaimer:string,hash:string}} EvidenceReport */

/** @type {readonly Severity[]} Least to most severe. */
export const severities=Object.freeze(['info','medium','high','critical']);
/** @param {Severity} severity @returns {number} 0..3, or -1 for an unknown value. */
export const rank=severity=>severities.indexOf(severity);
/** Days after which an attestation counts as stale; the boundary itself is stale. */
export const staleDays=90;

// STAND-IN (Tier C day 0, integrator commits the real one): labels and units().
/** Fixed label strings, so no module spells one differently. */
export const labels=Object.freeze({simulated:'[SIMULATED CAPABILITY]',drill:'[DRILL KEY]',
  committee:'[COMMITTEE]',reference:'[REFERENCE IMPLEMENTATION]'});
/** Horizon amount form, 7 decimals, int64 range. @returns {bigint} stroops. Throws on any other form. */
export function units(v){
  if(typeof v!=='string'||!/^(?:0|[1-9]\d{0,11})\.\d{7}$/.test(v))throw Error('Invalid amount.');
  const n=BigInt(v.replace('.',''));
  if(n>2n**63n-1n)throw Error('Invalid amount.');
  return n;
}
