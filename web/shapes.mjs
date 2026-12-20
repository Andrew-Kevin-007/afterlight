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

// Tier C shared shapes (docs/superpowers/specs/2026-12-21-tier-c.md).
/** Fixed label strings, so no module spells one differently. */
export const labels = Object.freeze({simulated: '[SIMULATED CAPABILITY]', drill: '[DRILL KEY]',
  committee: '[COMMITTEE]', reference: '[REFERENCE IMPLEMENTATION]'});
/** Horizon amount form, 7 decimals, int64 range. @returns {bigint} stroops. Throws on any other form. */
export function units(v) {
  if (typeof v !== 'string' || !/^(?:0|[1-9]\d{0,11})\.\d{7}$/.test(v)) throw Error('Invalid amount.');
  const n = BigInt(v.replace('.', ''));
  if (n > 0x7fffffffffffffffn) throw Error('Invalid amount.');
  return n;
}
/** @typedef {'native'|string} AssetId 'native' or CODE:G-issuer (issuer passes publicAddress). */
/** @typedef {string} Units An amount in the asset's own units, Horizon form. Never a price. */
/** @typedef {{code:string,severity:Severity,text:string,subject?:string}} Finding */

/** Smart account (C1). Signers are ids, not keys; scheme is what the verifier checks.
 * @typedef {{id:string,scheme:'ed25519'|'webauthn-p256'|'ml-dsa-65'|'ml-dsa-87'|'delegated',weight:number,device:number}} SmartSigner
 * @typedef {{id:string,context:'default'|'payment'|'admin'|'recovery',signers:string[],threshold:number,
 *   limit?:{asset:AssetId,amount:Units,periodHours:number},allowlist?:string[],delayHours?:number}} ContextRule
 * @typedef {{format:'afterlight-smart-policy',version:1,signers:SmartSigner[],rules:ContextRule[]}} SmartPolicy
 * @typedef {{op:'payment'|'admin'|'recovery',lockouts:number[][],attacks:number[][],
 *   singlePoints:{lockout:number[],attack:number[]},bounded:boolean,cancellable:boolean|null}} OpReading
 * @typedef {{format:'afterlight-smart-sim',version:1,ops:OpReading[],recoverable:boolean,capBypass:boolean,
 *   findings:Finding[],assumptions:string[],label:'[SIMULATED CAPABILITY]'}} SmartSim */

/** SEP-30 recovery servers (C1). Names and identity dates are self-reported and stay local.
 * @typedef {{key:string,name:string,identities:Array<{method:'stellar_address'|'phone_number'|'email',verified:string}>}} RecoveryServer
 * @typedef {{id:'device-lost'|'server-down'|'identity-stale'|'server-malicious'|'servers-collude'|'device-stolen',
 *   rescued:boolean|null,attacker:{payments:boolean,changes:boolean},why:string}} RecoveryScenario
 * @typedef {{format:'afterlight-sep30-sim',version:1,scenarios:RecoveryScenario[],can:string[],cannot:string[],
 *   findings:Finding[],assumptions:string[],label:'[SIMULATED CAPABILITY]'}} RecoverySim */

/** Key custody (C1). Every field is typed by the team; the browser observes none of it.
 * @typedef {{signer:string,kind:'hardware'|'passkey'|'software'|'unknown',binding:'device-bound'|'synced'|'unknown',
 *   device:string,platformAccount:string|null,backup:string|null,confirmed:string|null}} KeyCustody */

/** Post-quantum readiness (C2).
 * @typedef {{key:string,family:'elliptic'|'hash'|'preauth',firstSeen:string|null}} PqSigner
 * @typedef {{id:string,status:'done'|'todo'|'waiting',text:string,source:string}} PqStep
 * @typedef {{format:'afterlight-pq',version:1,signers:PqSigner[],steps:PqStep[],
 *   evidence:Array<{title:string,hash:string,ledger:number,labels:string[]}>,findings:Finding[]}} PqReport */

/** Vertical preset (C2). emphasis names readiness-v1 criterion ids; it orders them and never reweights them.
 * @typedef {{id:'anchor-issuer'|'grant-program'|'protocol-treasury'|'family-office',label:string,
 *   policy:{weights:number[],low:number,med:number,high:number},holders:Array<{role:string,device:string,location:string,backup?:string}>,
 *   emphasis:string[],risks:Finding[],evidence:{account:boolean}}} Preset */

/** Agent guardrails (C2). One asset per rule set; the window is a rolling 24 hours.
 * @typedef {{agent:string,asset:AssetId,perTx:Units,daily:Units,cosignAbove:Units,allowlist:string[],revoked:boolean}} AgentRules
 * @typedef {{at:number,to:string,asset:AssetId,amount:Units}} AgentPayment
 * @typedef {{verdict:'allow'|'cosign'|'deny',reasons:string[],window:Units}} AgentDecision */

/** SDK assurance summary (C3).
 * @typedef {{format:'afterlight-assurance',version:1,account:string,network:'public'|'test'|'sample',ledger:number|null,
 *   devices:'given'|'organisation'|'assumed-separate',survives:number|null,
 *   attackers:{payments:number|null,changes:number|null},singlePoints:{payments:{lockout:number[],attack:number[]},
 *   changes:{lockout:number[],attack:number[]}}|null,unmodelled:number,severity:Severity,findings:Finding[],labels:string[]}} AssuranceSummary */

/** Tier D (docs/superpowers/specs/2026-12-22-tier-d.md). `who` holds org labels or role names; they stay local.
 * @typedef {'assess'|'contain'|'repair'|'verify'|'record'|'prepare'|'generate'|'backup'|'enrol'|'succession'} Phase
 * @typedef {{id:string,phase:Phase,who:string[],text:string,check:string|null,
 *   source:'compiler'|'firewall'|'fixes'|'org'|'custody'|'soroban'|'recovery30'|'practice'|'guidance',
 *   verdict?:'allow'|'warn'|'block'}} Step
 * @typedef {'coordinator'|'holder'|'witness'|'backup-custodian'} CeremonyRole
 * @typedef {{format:'afterlight-ceremony',version:1,account:string,network:'public'|'test'|'sample',
 *   roles:Array<{role:CeremonyRole,person:string|null,keys:string[]}>,steps:Step[],findings:Finding[],
 *   assumptions:string[],label:'[SIMULATED CAPABILITY]'}} CeremonyPlan
 * @typedef {'lost-key'|'stolen-device'|'departed-signer'|'compromised-signer'} IncidentKind
 * @typedef {'remove-key'|'race-remove'|'move-funds'|'locked-out'} IncidentAction
 * @typedef {{format:'afterlight-runbook',version:1,account:string,network:'public'|'test'|'sample',
 *   incident:{kind:IncidentKind,keys:string[]},action:IncidentAction,steps:Step[],doNot:string[],
 *   findings:Finding[],assumptions:string[],label:'[SIMULATED CAPABILITY]'}} Runbook
 * @typedef {{format:'afterlight-checklist',version:1,kind:'ceremony'|'runbook'|'succession',account:string,
 *   steps:string[],done:string[]}} Checklist  steps are Step ids at creation; done is a subset.
 * @typedef {{id:string,seed:number,prompt:string,snapshot:object,devices:number[],incident:{kind:IncidentKind,keys:string[]},
 *   choices:IncidentAction[],expected:IncidentAction,why:string,label:'[SIMULATED CAPABILITY]'}} TrainingDrill
 * @typedef {{format:'afterlight-training',version:1,attempts:Array<{drill:string,chosen:IncidentAction,correct:boolean,at:string}>}} TrainingProgress
 * @typedef {{format:'afterlight-inheritance',version:1,before:object,after:object,preauthWeight:number,
 *   findings:Finding[],assumptions:string[],label:'[SIMULATED CAPABILITY]'}} InheritanceReading  before/after are compile() results.
 * @typedef {{id:'social-recovery'|'inheritance-delay'|'sep30-recovery'|'classic-preauth-inheritance',label:string,
 *   model:'smart'|'sep30'|'classic-preauth',title:string,holders:Array<{role:string,device:string,location:string}>,
 *   reading:SmartSim|RecoverySim|InheritanceReading,snapshot?:object,steps:Step[],findings:Finding[],assumptions:string[],
 *   label:'[SIMULATED CAPABILITY]'}} GuardianTemplate
 * @typedef {{format:'afterlight-succession',version:1,steps:Step[],privacy:string,findings:Finding[],
 *   assumptions:string[],label:'[SIMULATED CAPABILITY]'}} SuccessionDrill
 * @typedef {{id:string,label:string,kind:'vertical'|'guardian'}} PresetEntry  One picker row.
 * @typedef {{feature:string,severity:Severity,text:string}} Loss
 * @typedef {{format:'afterlight-import',version:1,source:'safe'|'squads',policy:SmartPolicy,classic:object|null,
 *   ids:Array<{id:string,foreign:string}>,sim:SmartSim,lost:Loss[],assumptions:string[],label:'[SIMULATED CAPABILITY]'}} ImportResult */
/** Largest pasted import, in UTF-16 code units, checked before JSON.parse. */
export const maxImportChars = 65536;
