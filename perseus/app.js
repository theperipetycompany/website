(function () {
  'use strict';

  const DEFAULT_GATEWAY = 'https://perseus-admin-gateway.theperipetycompany.workers.dev';
  const STORAGE_TOKEN = 'perseus_session_token';
  const STORAGE_GATEWAY = 'perseus_gateway_url';
  const TABS = ['cra-switch', 'change-guard', 'merge-notary', 'limit-guard', 'nhi-as-code', 'blastdrum'];
  const APP_LIFECYCLE = Object.freeze({
    'cra-switch': { status: 'active', label: 'Active · Primary (85–90%)', note: 'Primary Path A focus: EU CRA Article 14 compliance rail on Cloudflare Workers.' },
    'change-guard': { status: 'active', label: 'Active · Passive Option', note: 'Passive Atlassian Marketplace option — live 2026-12-18 (Runs on Atlassian + Partner Supported; 0% feature dev; Day-90 gate 2027-03-18).' },
    'merge-notary': { status: 'paused', label: 'Paused', note: 'Paused under Path A Executive Board directive (2026-12-01). No active polling or dev cycles.' },
    'limit-guard': { status: 'archived', label: 'Decommissioned / Archived', note: 'Killed / decommissioned under Path A Executive Board directive (2026-12-01). No live polling.' },
    'nhi-as-code': { status: 'archived', label: 'Decommissioned / Archived', note: 'Commercial SaaS killed / archived under Path A Executive Board directive (2026-12-01). Fusepin was previously merged here; no live polling.' },
    blastdrum: { status: 'archived', label: 'Decommissioned / Archived', note: 'Killed / decommissioned under Path A Executive Board directive (2026-12-01). Infrastructure (peripety-detonation-api, blastdrum-web, detonation-admin-db) deleted.' },
  });
  // Keep Loop A social drafts hidden until traction warrants social posting (D1 & cron remain intact)
  const SHOW_LOOP_A_SOCIAL = false;

  const state = {
    activeTab: resolveInitialTab(),
    session: null,
    portfolio: null,
    tabData: Object.create(null),
    nhiPage: 1,
    forgeProbes: Object.create(null),
    mintedKeys: Object.create(null),
    explainerCollapsed: Object.create(null),
    explainerTheater: Object.create(null),
    queueFilters: {
      loopA: null,
      loopB: null,
      hitl: null,
    },
  };

  const EXPLAINER_CONFIG = Object.freeze({
    'change-guard': {
      path: './explainers/change-guard.html',
      title: 'AuditBinder · Interactive Explainer',
      tagline: 'Audit-grade Jira Cloud change evidence · 6 deterministic controls, Forge SQL & Marketplace economics',
    },
    'limit-guard': {
      path: './explainers/limit-guard.html',
      title: 'Limit Guard · Interactive Explainer',
      tagline: 'Real-time Jira Cloud configuration guardrails · 11 enforced limits, zero egress & Cloud pricing',
    },
    'cra-switch': {
      path: './explainers/cra-switch.html',
      title: 'CRA Switch · Interactive Explainer',
      tagline: 'EU Cyber Resilience Act Article 14 compliance rail · KEV/EUVD telemetry, Customer-Owned AWS S3 Object Lock (WORM) & Path to $1M ARR',
    },
    'nhi-as-code': {
      path: './explainers/nhi-as-code.html',
      title: 'NHI As Code · Archived Explainer',
      tagline: 'Archived commercial SaaS explainer (decommissioned under Path A).',
    },
    'merge-notary': {
      path: './explainers/merge-notary.html',
      title: 'MergeNotary · Paused Explainer',
      tagline: 'Paused AI-PR Segregation of Duties & signed audit log explainer.',
    },
    blastdrum: {
      path: './explainers/blastdrum.html',
      title: 'Blastdrum · Archived Explainer',
      tagline: 'Archived n8n & Dify workflow scanner explainer (decommissioned under Path A).',
    },
  });

  // -------------------------------------------------------------------------
  // Safe DOM Helpers (zero innerHTML with untrusted data)
  // -------------------------------------------------------------------------

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'className') node.className = String(v);
        else if (k === 'text') node.textContent = String(v);
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === 'checked' || k === 'disabled' || k === 'required' || k === 'selected') {
          node[k] = Boolean(v);
        } else if (k === 'value') {
          node.value = String(v);
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (children !== undefined && children !== null) {
      appendChildren(node, children);
    }
    return node;
  }

  function appendChildren(parent, children) {
    if (Array.isArray(children)) {
      for (const c of children) appendChildren(parent, c);
    } else if (children instanceof Node) {
      parent.appendChild(children);
    } else if (children !== undefined && children !== null && children !== false) {
      parent.appendChild(document.createTextNode(String(children)));
    }
  }

  function clearEl(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function safeHref(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return null;
  }

  function extLink(label, url, className) {
    const href = safeHref(url);
    if (!href) return el('span', { className: 'subtle', text: label });
    return el('a', {
      href,
      target: '_blank',
      rel: 'noopener noreferrer',
      className: className || '',
      text: label,
    });
  }

  function pill(text, tone, withDot) {
    const cls = tone ? `pill pill-${tone}` : 'pill';
    const children = [];
    if (withDot && tone) {
      children.push(el('span', { className: `dot dot-${tone}` }));
    }
    children.push(String(text));
    return el('span', { className: cls }, children);
  }

  function formatUsd(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '$0';
    return '$' + (n % 1 === 0 ? n.toLocaleString('en-US') : n.toFixed(2));
  }

  function formatCents(cents, currency) {
    if (cents === undefined || cents === null || !Number.isFinite(Number(cents))) return '—';
    const cur = String(currency || 'USD').toUpperCase();
    const val = (Number(cents) / 100).toFixed(2);
    if (cur === 'USD' || cur === 'USDC') return `$${val}${cur === 'USDC' ? ' USDC' : ''}`;
    return `${val} ${cur}`;
  }

  function shortTime(iso) {
    if (!iso) return '—';
    return String(iso).replace('T', ' ').slice(0, 19) + 'Z';
  }

  function copyWithFeedback(text, buttonEl) {
    if (!navigator.clipboard || !navigator.clipboard.writeText) return;
    const orig = buttonEl.getAttribute('data-orig') || buttonEl.textContent || 'Copy';
    buttonEl.setAttribute('data-orig', orig);
    navigator.clipboard.writeText(String(text || '')).then(function () {
      buttonEl.textContent = 'Copied';
      window.setTimeout(function () {
        buttonEl.textContent = orig;
      }, 1500);
    }).catch(function () {});
  }

  // -------------------------------------------------------------------------
  // Founder Hover / Focus Smart Tooltip Engine & All-6-App Catalog
  // -------------------------------------------------------------------------

  const APP_TAB_TIPS = Object.freeze({
    'change-guard': {
      title: 'AuditBinder · Atlassian Forge',
      body: 'Read-only Jira Cloud & JSM compliance app. Proves 6 SOC 2 / ISO 27001 / DORA change-management controls (Segregation of Duties, pre-deploy approval, workflow trail, PR traceability, test evidence, post-closure tampering) and exports SHA-256 Evidence Binders. Paid via Atlassian Marketplace.',
    },
    'limit-guard': {
      title: 'Limit Guard · Atlassian Forge',
      body: 'Read-only Jira Cloud guardrail monitor tracking 11 hard Atlassian configuration limits (700 fields/space, 20k custom field options, 500 MB HTTP 413 payload cap) with Blast-Radius dependency mapping and safe Admin Cleanup Packs.',
    },
    'cra-switch': {
      title: 'CRA Switch · EU CRA Compliance Rail',
      body: 'Git-native EU Cyber Resilience Act (CRA) Article 14 platform on Cloudflare Workers + D1 + R2. Watches CISA KEV / ENISA EUVD / OSV every 15 min, runs 4-state VEX triage, generates 1:1 ENISA SRP worksheets, serves Ed25519-signed OpenVEX, and tracks Phase 2 CRA-File demand.',
    },
    'nhi-as-code': {
      title: 'NHI As Code · NHI Governance & Agentic CI Detonation (v1.1.0)',
      body: 'Zero-secret CI/CD non-human identity control plane on Cloudflare Workers. Audits GitHub Actions for static credentials, runs folded-in Agentic CI runtime detonation (3 oracles, 10 CVE probes), opens automated StringEquals AWS OIDC & SHA-pinning PRs, serves /llms.txt + SKILL.md, and signs Ed25519 SOC 2 / ISO 27001 evidence.',
    },
    'merge-notary': {
      title: 'MergeNotary · Paused',
      body: 'Paused under Path A Executive Board directive (2026-12-01). No live polling.',
    },
    blastdrum: {
      title: 'Blastdrum · Archived',
      body: 'Decommissioned under Path A Executive Board directive (2026-12-01). Infrastructure deleted; zero live polling.',
    },
  });

  const KPI_TIPS = Object.freeze({
    'Estimated MRR': 'Estimated Monthly Recurring Revenue from active paid subscriptions (or manual Atlassian Marketplace ledger for Forge apps). ARR below is MRR × 12.',
    'Active Installations': 'Total Jira Cloud sites with this Forge app installed, broken down into active Marketplace evaluations vs. paying licensed sites.',
    'Marketplace Rating': 'Public Atlassian Marketplace star rating (scored out of 4.0 stars on Atlassian Marketplace) and total customer reviews.',
    'Forge Release & Support': 'Currently deployed Atlassian Forge app version, open JSM support tickets, and Forge SQL tenant data retention window.',
    'Total Installations': 'Total GitHub App installations of CRA-Switch across organizations (excluding internal canary). Reaching 100 active installs unlocks GitHub Marketplace Verified Publisher eligibility.',
    'Monitored Repos': 'Public and private GitHub repositories connected to CRA-Switch, plus total exploit advisories currently indexed from CISA KEV, ENISA EUVD, and OSV/GHSA.',
    'Open KEV Alerts': 'Open actively exploited vulnerabilities across monitored repos. Split between 4h Triage SLA (unconfirmed lockfile matches awaiting reachability review — statutory clock NOT started) and 24h Confirmed (vendor-confirmed exploited vulnerabilities under active EU CRA Article 14 deadlines).',
    'Published Advisories': 'SEO-indexed public CVE/supply-chain advisory pages live at craswitch.dev/feed and /advisories/:cveId (Loop A organic developer acquisition).',
    'Active 7-Day Previews': 'Clean, non-indexable (noindex, nofollow) 7-day buyer-proof OpenVEX preview links minted for US/UK corporate outreach — auto-pruned after expiry.',
    'Loop A Pending Drafts': 'Auto-drafted X/Bluesky/LinkedIn supply-chain CVE posts waiting in gtm_advisory_drafts for your manual review and copy/paste publishing.',
    'Loop B Queued Leads': 'Strictly US corporate and UK Ltd/PLC commercial software leads waiting in gtm_prospects for your approval before CSV export.',
    'Permanent Suppressions': 'Emails and domains permanently opted out or bounced in gtm_suppressions (via Resend Svix webhook or manual Suppress). Never contacted or exported again.',
    'Early-Access Signups': 'Painted-door waitlist signups for Phase 2 CRA-File (Dec 2027 Annex VII Technical File compiler). 15 verified signups within 60 days is your Go/No-Go gate before building Phase 2 backend infrastructure.',
    'Founder-Prepay (-30%)': 'Waitlist leads who explicitly opted into being contacted about locking annual founder pricing (-30%) — your strongest willingness-to-pay signal.',
    'cra.yaml Downloads': 'Anonymous aggregate download count from the free client-side /tools/cra-yaml-builder generator (zero PII or IP addresses stored).',
    'Tool -> Waitlist Conv.': 'Ratio of CRA-File early-access waitlist signups compared to anonymous cra.yaml downloads — measures tool-led demand conversion.',
    'Orgs & GitHub Installs': 'Total organizations tracked in NHI As Code and active GitHub App installations authorized to run zero-secret OIDC scans and remediation PRs.',
    'NHI Posture & Remediation': 'Total discovered Non-Human Identities (service accounts, static keys, tokens), open/critical security findings, and automated OIDC/SHA-pinning PRs opened vs. merged.',
    'Integrity & Canary': 'Health of the Ed25519 hash-chained compliance audit log (VERIFIED means zero tampering across checkpoints), latest synthetic canary status, and public /trust portals.',
    Organizations: 'Customer organizations registered in MergeNotary D1, along with the count of public /trust/<slug> and SVG SoD posture badges currently enabled.',
    'Transparency Log Receipts': 'Total Ed25519 + RFC-3161 notarized AI-PR SoD receipts sealed in the append-only external transparency log, plus non-compliant SoD findings flagged.',
    'Integrity & Notary Canary': 'Live verification of MergeNotary’s per-org hash-chained transparency log, Ed25519 signing key readiness, and 6-step synthetic security canary.',
    'Fusepin MRR': 'Monthly Recurring Revenue strictly isolated to brand="fusepin" Pro ($49) and Team ($199) subscribers.',
    'Blastdrum MRR': 'Monthly Recurring Revenue strictly isolated to brand="blastdrum" Pro ($49) and Team ($199) subscribers.',
    'Active Subscribers': 'Currently active paying accounts for this specific brand (strictly isolated — Fusepin and Blastdrum accounts never mix).',
    'Sweeps Consumed': 'Total paid 48h probe feed sweeps executed by this brand’s CLI/Action subscribers during the current monthly billing cycle.',
    'Active License Keys': 'Unrevoked API keys currently authorized for this brand’s prefix (fp_live_ for Fusepin, bd_live_ for Blastdrum). Only SHA-256 hashes are stored in D1.',
    'Workflows Audited': 'Total public MIT/Apache-2.0 n8n & Dify workflows scanned to produce the public Blastdrum Index benchmark dataset.',
    'Failed (Critical)': 'Percentage of audited community workflows that triggered a critical security finding such as a Lethal Trifecta taint path or canary leak.',
    'Passed / Review': 'Percentage of audited workflows that passed cleanly vs. workflows containing opaque HTTP/SaaS sinks requiring human review.',
  });

  const SECTION_TIPS = [
    ['Marketplace KPI & Release Ledger', 'Manual & API-synced business ledger stored in Perseus D1 (forge_app_metrics). Update installs, MRR, ratings, or tickets here anytime until Atlassian Vendor API auto-sync is connected.'],
    ['Live Documentation & Support Health', 'Runs live HTTP GET checks from the gateway against your public Docs, Privacy Policy, EULA, and Atlassian Support Portal — required to stay HTTP 200 for Atlassian Marketplace compliance.'],
    ['6 Deterministic Compliance Controls', 'The 6 tamper-evident audit checks AuditBinder evaluates on every Jira Cloud & JSM deployment cycle for SOC 2, ISO 27001, and DORA auditors.'],
    ['11 Enforced Jira Cloud Configuration Limits', 'The 11 official Atlassian Jira Cloud scalability guardrails Limit Guard monitors across spaces and schemes before admins hit hard errors or HTTP 413 payload caps.'],
    ['Atlassian Cloud Pricing Schedule', 'Graduated Paid-via-Atlassian user-tier pricing bands (plus interactive gross & net-after-15%-Marketplace-fee revenue calculator on AuditBinder).'],
    ['Architecture & Artifacts', 'Pure Runs-on-Atlassian Forge capabilities: zero external egress, tenant-isolated Forge SQL storage, and deterministic audit artifact exports.'],
    ['Forge CLI Operations Runbook', 'Copy-paste terminal commands to lint, test, stage, and deploy this Atlassian Forge app from your local machine.'],
    ['Exploit Feed Sync Health', 'Health of CRA-Switch’s 15-minute cron that pulls CISA KEV, ENISA EUVD, and OSV/GHSA advisories and checks SHA-256 feed checksums for changes.'],
    ['Daily Synthetic Canary', 'Automated 03:00 UTC end-to-end self-test verifying lockfile parsing, D1 indexing, KEV/VEX matching, ENISA schema validation, Ed25519 signing, and R2 artifact round-trip.'],
    ['Connected Installations', 'GitHub/GitLab organizations that installed CRA-Switch, showing their current billing plan (Free OSS / Team $49 / Scale $149 / Org $399), repo count, and open alerts.'],
    ['Recent Billing Events', 'Immutable webhook ledger recording Polar.sh Merchant-of-Record subscriptions (monthly & annual) and GitHub Marketplace events.'],
    ['Loop A — Supply-Chain Advisory Drafts', 'Event-driven supply-chain CVE social drafts auto-generated from live KEV/EUVD/OSV feeds. Reviewing here moves drafts between Pending, Approved, Published, and Discarded — never auto-posts.'],
    ['Loop B — US & UK Corporate Prospect Queue', 'Compliant outbound lead queue strictly gated to US corporate and UK Ltd/PLC software vendors with verified EU commercial signals. Approve marks leads ready for CSV export (never auto-sends emails).'],
    ['MCP Specifier Channel — Kill-Switch Telemetry', 'Tracks Option 3 Remote Streamable HTTP MCP adoption (mcp.craswitch.dev/mcp) against Board Day-30 (>=100 unique free callers), Day-60 (>=5 OAuth workspace linkings), and Day-90 (>=2 MCP-attributed paid conversions) gates. Zero raw IP storage (daily salted hashes only).'],
    ['Phase 2 Demand — CRA-File Early Access', 'Tracks real buyer demand for Phase 2 CRA-File (Dec 2027 Annex VII Technical File compiler) from the landing page and /tools/cra-yaml-builder before building Phase 2 backend infrastructure.'],
    ['Mint 7-Day Clean Buyer-Proof Preview', 'Creates a temporary, non-indexable (noindex, nofollow) clean OpenVEX preview URL valid for 1–7 days to share safely with prospective buyers — strictly blocked from exposing active exploit alerts.'],
    ['HITL Social & Advisory Approval Queue', 'Legacy v2 human-in-the-loop social draft queue. Shown only when non-empty; zero autonomous posting without founder approval.'],
    ['Customer-Owned Evidence Exports', 'Audit log of signed Ed25519 / RFC-3161 10-year WORM evidence bundles exported directly to customers’ own GitHub Releases/Repos or Customer-Owned AWS S3 Object Lock buckets.'],
    ['Open Article 14 KEV Alerts', 'Active KEV matches across monitored repos. Raw lockfile hits start in TRIAGE 4H (internal reachability SLA) and only enter CONFIRMED 24H (statutory ENISA reporting clock) after vendor confirmation.'],
    ['Production Configuration Readiness', 'Live boolean check of required Cloudflare Workers bindings and secrets (e.g., D1, Ed25519 keys, GitHub App, Polar, Resend) — never renders actual secret values.'],
    ['Organizations & Posture', 'Customer organizations onboarded to NHI As Code, showing their latest posture score/grade, Ed25519 audit-chain checkpoint status, and 1-click Public Trust Portal toggle.'],
    ['GitHub App Installations', 'GitHub accounts connected to NHI As Code authorized to scan workflows and open automated OIDC / SHA-pinning remediation PRs.'],
    ['Polar.sh Subscriptions', 'Recurring Polar.sh Merchant-of-Record subscriptions synced into NHI As Code D1 across Starter ($49), Team ($249), Growth ($599), and Scale ($1,299) tiers.'],
    ['Remediation Pull Requests', 'Automated GitHub PRs opened by NHI As Code to replace static cloud secrets with short-lived OIDC federation or pin GitHub Actions to immutable commit SHAs.'],
    ['Offboarding Playbook Events', 'Metadata-only departure blast-radius audits listing every Non-Human Identity touched by a departing engineer so teams can rotate/revoke cleanly.'],
    ['Customer Append-Only Audit Log', 'Per-organization SHA-256 hash-chained compliance ledger proving every NHI scan, remediation, and policy decision has not been tampered with.'],
    ['Platform Operator Audit Log', 'Isolated admin-only audit trail recording founder/operator actions without ever polluting customer cryptographic hash chains.'],
    ['Mint Fusepin License Key', 'Manually issue a brand-locked fp_live_ API key for a customer or demo. Plaintext is shown once immediately after creation; only its SHA-256 hash is stored in D1.'],
    ['Mint Blastdrum License Key', 'Manually issue a brand-locked bd_live_ API key for a customer or demo. Plaintext is shown once immediately after creation; only its SHA-256 hash is stored in D1.'],
    ['Subscribers & Quotas', 'Brand-isolated subscriber accounts showing tier, active/canceled status, and monthly sweep quota consumption with instant Reset Sweeps and Suspend/Activate controls.'],
    ['License Keys', 'Active and revoked SHA-256 hashed API keys for this brand. Clicking Revoke immediately invalidates the key on every edge API route.'],
    ['Sweep Executions', 'Real-time log of paid CLI/GitHub Action drill sweeps consuming monthly subscriber quotas on the Detonation API.'],
    ['Billing Webhooks', 'Idempotent Stripe/Polar webhook processing ledger proving subscription creation, renewal, and cancellation events are never double-applied.'],
    ['Billing & API Readiness', 'Boolean health check of Cloudflare bindings, Stripe/Polar secrets, and brand isolation configuration on peripety-detonation-api.'],
    ['48h Pro Probe Feed', 'Live paid adversarial probe templates served via /v1/templates/feed to Pro & Team subscribers (strictly isolated by brand API key prefix).'],
    ['Agentic CI Runtime Detonation Probes', 'The 10 zero-dep adversarial CVE/injection probes (FP-01..FP-10) folded from Fusepin into NHI As Code v1.1.0 targeting claude-code-action, codex-action, run-gemini-cli, CLAUDE.md, AGENTS.md, .claude/settings*.json, .git/config, and .mcp.json.'],
    ['3 Orthogonal Runtime Oracles', 'The 3 independent runtime invariants enforced by npx @nhiascode/cli detonate . --json (canary-leak, taint-on-read, persistence-write) behind a Hard-Abort Zero-Secret Preflight Gate (exit 4 on live credentials).'],
    ['Fusepin Built-In Adversarial CI/CD Drill Templates', 'The 10 offline synthetic attack drills shipped inside npx fusepin testing CLAUDE.md, .mcp.json, .git/config, and GitHub Actions Cache defenses.'],
    ['3 Orthogonal Safety Oracles', 'The 3 independent runtime invariants Fusepin enforces during drills (zero canary persistence, taint-on-read detection, and local egress interception) without ever touching real production secrets.'],
    ['Blastdrum Index Live Benchmark Telemetry', 'Aggregated vulnerability prevalence across audited open-source n8n & Dify workflows (MIT/Apache-2.0 only) powering Blastdrum’s public research index.'],
    ['6 Offline DAG Detection Engines', 'The 6 static & 2-turn mocked-runtime engines inside npx blastdrum (Lethal Trifecta DAG taint, JS/Python Code AST sinks, AI memory sleepers, opaque sinks, expression injection, canary leak oracle).'],
    ['6 Deterministic AI-PR SoD Rules', 'The 6 Segregation-of-Duties controls (MN-SOD-001..MN-SOD-006) MergeNotary enforces across GitHub bot-triggered PRs and local AI agent sessions before sealing Ed25519 + RFC-3161 receipts.'],
    ['Pricing Tiers & Zero-Auth AX CLI Runbook', 'Self-serve Polar.sh subscription plans (Free OSS $0 / Starter $49 / Growth $199), pinned GitHub Action SHA, and copy-paste @mergenotary/cli commands.'],
    ['Organizations & Public Trust Badges', 'Registered MergeNotary organizations with live 1-click toggles to publish or hide each org’s public /trust/<slug> portal and /badge/<slug>.svg SoD badge.'],
    ['Notary Milestones & Operator Links', 'Auto-computed MergeNotary launch, billing, signing-key, and transparency-log milestones alongside 1-click links to mergenotary.dev, JWKS, /llms.txt, SKILL.md, npm, and GitHub Marketplace.'],
    ['Founder Execution Checklist', 'Your prioritized launch, security, growth, and billing tasks persisted live in Cloudflare D1. Completing launch items automatically unlocks your Launch Ready milestones.'],
    ['Growth & Governance Milestones', 'Auto-computed strategic inflection points (First Paying Customer, 100 Installs Verified Publisher, MRR legal/SOC 2 gates, and Bet #2 triggers) plus quick operator links.'],
    ['Vendor Milestones & Operator Links', 'Auto-computed Atlassian Marketplace growth milestones alongside 1-click links to your Atlassian Developer Console, Vendor Portal, Docs, Legal pages, and GitHub repo.'],
  ];

  const TH_TIPS = Object.freeze({
    Jurisdiction: 'Verified corporate headquarters country & legal entity type (strictly US corporate or UK Ltd/PLC only — EU/EEA/CA/AU/sole traders are hard-blocked).',
    'Repo & Proof': 'Public GitHub repository plus verifiable HTTPS links to the company’s EU commercial signal and public non-security contact source.',
    '7-Day Preview': 'Non-indexable (noindex, nofollow) clean buyer-proof OpenVEX preview URL valid for 7 days.',
    'Triage / Stage': '4-state EU CRA triage status: TRIAGE 4H (internal reachability review; 24h statutory clock NOT started) vs. CONFIRMED 24H (active statutory ENISA deadline).',
    Deadline: 'Either the 4-hour internal Triage SLA target (for unconfirmed matches) or the statutory 24-hour ENISA Early Warning deadline (for vendor-confirmed exploited CVEs).',
    Scope: 'Number of matched Package URLs (PURLs) across production dependencies in the latest scanned release.',
    Integrity: 'Cryptographic integrity proof: SHA-256 manifest digest plus Ed25519 signature or RFC-3161 trusted timestamp status.',
    'Audit Checkpoint': 'Latest automated verification of the organization’s SHA-256 hash-chained audit ledger (VERIFIED = unbroken chain; ALERT = mismatch).',
    'Public Trust': 'Controls whether the organization’s public /trust/<slug> posture portal and embeddable badge are publicly visible.',
    'Patch SHA': 'SHA-256 digest of the generated remediation diff proving exact patch integrity.',
    'Entry Hash': 'Cryptographic SHA-256 chain hash linking this audit log entry to all prior entries for tamper detection.',
    Sweeps: 'Monthly paid 48h probe feed sweeps used vs. the subscriber’s monthly tier allowance.',
    Prepay: 'Whether the Phase 2 CRA-File waitlist lead opted into locking annual founder pricing (-30%).',
    Source: 'Which page or free tool generated this lead (e.g., landing page vs. /tools/cra-yaml-builder).',
    'Scope / Limit': 'Atlassian Jira Cloud resource boundary or hard platform cap enforced by this control/guardrail.',
    'Detection Invariant': 'Exact runtime condition that causes a Fusepin adversarial drill to fail loudly.',
    'Analysis Scope': 'Attack class detected by this Blastdrum offline workflow DAG/AST engine.',
    Prevalence: 'Share of audited open-source n8n & Dify workflows in the Blastdrum Index exhibiting this risk signal.',
    'Checksum / Detail': 'Short SHA-256 hash of the fetched exploit feed payload (used to short-circuit unchanged polls) or latest error message.',
    Latency: 'Round-trip HTTP response time measured from the Perseus gateway.',
    Applicability: 'Deterministic legal classification: ART. 14 TRIGGER (active exploitation) vs. WATCHLIST ONLY (informational; no statutory reporting trigger).',
    'Affected NHIs': 'Total Non-Human Identities touched by the departing engineer (and how many are critical/privileged).',
    Migration: 'Type of automated remediation PR opened by NHI As Code (e.g., static AWS/GCP keys -> OIDC federation, or Action tag -> commit SHA).',
  });

  function resolveSectionTip(title) {
    if (!title) return '';
    for (const [prefix, body] of SECTION_TIPS) {
      if (title === prefix || title.startsWith(prefix) || title.includes(prefix)) {
        return body;
      }
    }
    return '';
  }

  function applyTip(node, tipBody, tipTitle) {
    if (!node || !tipBody) return node;
    node.setAttribute('data-tip', String(tipBody));
    if (tipTitle) node.setAttribute('data-tip-title', String(tipTitle));
    return node;
  }

  function makeTipBadge() {
    return el('span', { className: 'tip-badge', 'aria-hidden': 'true', text: '?' });
  }

  function initTooltipEngine() {
    if (document.getElementById('perseus-tooltip')) return;
    const tipTitleEl = el('div', { className: 'perseus-tooltip-title' });
    const tipBodyEl = el('div', { className: 'perseus-tooltip-body' });
    const tooltipEl = el('div', { id: 'perseus-tooltip', className: 'perseus-tooltip hidden', role: 'tooltip' }, [
      tipTitleEl,
      tipBodyEl,
    ]);
    document.body.appendChild(tooltipEl);

    let activeTarget = null;
    let showTimer = null;

    function hideTooltip() {
      if (showTimer) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      activeTarget = null;
      tooltipEl.classList.remove('visible');
      tooltipEl.classList.add('hidden');
    }

    function positionTooltip(target) {
      const rect = target.getBoundingClientRect();
      tooltipEl.classList.remove('hidden');
      const tipRect = tooltipEl.getBoundingClientRect();
      const margin = 12;
      const gap = 8;

      let left = rect.left + rect.width / 2 - tipRect.width / 2;
      left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));

      let top = rect.top - tipRect.height - gap;
      if (top < margin) {
        top = rect.bottom + gap;
      }
      if (top + tipRect.height > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - tipRect.height - margin);
      }

      tooltipEl.style.left = `${Math.round(left)}px`;
      tooltipEl.style.top = `${Math.round(top)}px`;
    }

    function showForTarget(target) {
      const body = target.getAttribute('data-tip');
      if (!body) return;
      const title = target.getAttribute('data-tip-title') || '';
      activeTarget = target;
      if (showTimer) window.clearTimeout(showTimer);
      showTimer = window.setTimeout(() => {
        if (activeTarget !== target || !document.body.contains(target)) return;
        tipTitleEl.textContent = title;
        tipTitleEl.classList.toggle('hidden', !title);
        tipBodyEl.textContent = body;
        positionTooltip(target);
        tooltipEl.classList.add('visible');
      }, 110);
    }

    document.addEventListener('mouseover', (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest('[data-tip]') : null;
      if (!target) {
        if (activeTarget) hideTooltip();
        return;
      }
      if (target === activeTarget) return;
      showForTarget(target);
    });

    document.addEventListener('mouseout', (ev) => {
      if (!activeTarget) return;
      const related = ev.relatedTarget;
      if (related && activeTarget.contains(related)) return;
      const nextTip = related && related.closest ? related.closest('[data-tip]') : null;
      if (nextTip && nextTip !== activeTarget) {
        showForTarget(nextTip);
        return;
      }
      hideTooltip();
    });

    document.addEventListener('focusin', (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest('[data-tip]') : null;
      if (target) showForTarget(target);
    });

    document.addEventListener('focusout', (ev) => {
      if (!activeTarget) return;
      const related = ev.relatedTarget;
      if (related && activeTarget.contains(related)) return;
      hideTooltip();
    });

    window.addEventListener('scroll', hideTooltip, { passive: true });
    window.addEventListener('resize', hideTooltip, { passive: true });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') hideTooltip();
    });
  }

  function wireStaticShellTooltips() {
    // Top header controls
    applyTip(
      document.getElementById('global-status-pill'),
      'Aggregate real-time health badge across the 2 active Path A apps (CRA Switch + AuditBinder). Turns green when every active app is reachable and open alerts/tickets are zero.',
      'Initiative Status',
    );
    applyTip(
      document.getElementById('session-badge'),
      'Your active revocable server-side D1 operator session prefix and UTC expiration time (4-hour TTL).',
      'Operator Session',
    );
    applyTip(
      document.getElementById('refresh-all-btn'),
      'Re-fetches live telemetry across active Path A apps and refreshes the active tab in place without resetting your scroll position.',
      'Refresh Telemetry',
    );
    applyTip(
      document.getElementById('open-audit-btn'),
      'Opens the unified append-only control-plane audit log (perseus_audit_log) recording every operator action across all 6 apps.',
      'Unified Audit Log',
    );
    applyTip(
      document.getElementById('revoke-all-btn'),
      'Emergency kill-switch: immediately revokes EVERY active Perseus operator session across all devices/browsers in Cloudflare D1.',
      'Revoke All Sessions',
    );
    applyTip(
      document.getElementById('logout-btn'),
      'Locks the console immediately, clears your browser token, and revokes this session server-side in D1.',
      'Lock & Sign Out',
    );

    // All 6 App Tabs
    const tabBtns = document.querySelectorAll('#app-tablist [data-tab]');
    tabBtns.forEach((btn) => {
      const tabId = btn.getAttribute('data-tab');
      const info = tabId ? APP_TAB_TIPS[tabId] : null;
      if (info) applyTip(btn, info.body, info.title);
    });

    // Global Portfolio Strip cards
    const pfCards = document.querySelectorAll('.portfolio-strip .card');
    const pfTips = [
      { title: 'Combined Perseus MRR', body: 'Sum of Monthly Recurring Revenue across the 2 active Path A apps (CRA Switch + AuditBinder). ARR = Combined MRR × 12.' },
      { title: 'Active Installs & Accounts', body: 'Combined active GitHub App organizations (CRA Switch) and Atlassian Jira Cloud sites (AuditBinder).' },
      { title: 'Initiative Health', body: 'Count of active Path A apps currently reporting nominal health (CRA Switch + AuditBinder).' },
      { title: 'Open Alerts & Tickets', body: 'Combined count of open CRA Switch KEV alerts and open AuditBinder Atlassian support tickets requiring attention.' },
    ];
    pfCards.forEach((card, i) => {
      const info = pfTips[i];
      if (!info) return;
      applyTip(card, info.body, info.title);
      const lbl = card.querySelector('.kpi-label');
      if (lbl && !lbl.querySelector('.tip-badge')) lbl.appendChild(makeTipBadge());
    });
  }

  function buildTable(headers, rows, emptyText) {
    const theadRow = el(
      'tr',
      null,
      headers.map((h) => {
        const th = el('th', { text: h });
        const tip = TH_TIPS[h];
        if (tip) applyTip(th, tip, h);
        return th;
      }),
    );
    const tbody = el('tbody');
    if (!rows || rows.length === 0) {
      tbody.appendChild(
        el('tr', null, el('td', { colspan: headers.length, className: 'subtle', text: emptyText || 'No records yet.' })),
      );
    } else {
      for (const r of rows) {
        const tr = el('tr');
        for (const cell of r) {
          if (cell instanceof Node && cell.nodeName === 'TD') {
            tr.appendChild(cell);
          } else {
            tr.appendChild(el('td', null, cell));
          }
        }
        tbody.appendChild(tr);
      }
    }
    return el('div', { className: 'table-wrap' }, el('table', null, [el('thead', null, theadRow), tbody]));
  }

  function buildSectionPanel(title, subtitle, rightNode, bodyNodes, explicitTip) {
    const tip = explicitTip || resolveSectionTip(title);
    const heading = el('h2', { className: tip ? 'section-heading-tip' : '' }, [
      el('span', { text: title }),
      tip ? makeTipBadge() : null,
    ]);
    if (tip) applyTip(heading, tip, title);
    return el('article', { className: 'panel' }, [
      el('div', { className: 'section-top' }, [
        el('div', null, [
          heading,
          subtitle ? el('div', { className: 'subtle', text: subtitle }) : null,
        ]),
        rightNode || null,
      ]),
      ...(Array.isArray(bodyNodes) ? bodyNodes : [bodyNodes]),
    ]);
  }

  function buildKpiCard(label, value, valueClass, subText, extraNode, explicitTip) {
    const tip = explicitTip || KPI_TIPS[label] || '';
    const labelEl = el('div', { className: 'kpi-label' }, [
      el('span', { text: label }),
      tip ? makeTipBadge() : null,
    ]);
    const card = el('article', { className: 'card' }, [
      labelEl,
      el('div', { className: `kpi-value ${valueClass || ''}`.trim(), text: String(value) }),
      subText ? el('div', { className: 'kpi-sub mono', text: subText }) : null,
      extraNode || null,
    ]);
    if (tip) applyTip(card, tip, label);
    return card;
  }

  function buildApprovalGuide(entries) {
    return el(
      'div',
      { className: 'approval-guide', role: 'note' },
      entries.map((item) =>
        el('div', { className: 'approval-guide-item' }, [
          el('strong', { text: `${item.label}:` }),
          el('span', { text: item.detail }),
        ]),
      ),
    );
  }

  function showToast(msg, isError) {
    let stack = document.getElementById('toast-stack');
    if (!stack) {
      stack = el('div', { id: 'toast-stack', className: 'toast-stack', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(stack);
    }
    const toast = el('div', {
      className: `toast-item ${isError ? 'toast-err' : 'toast-ok'}`,
      text: msg,
    });
    stack.appendChild(toast);
    while (stack.children.length > 4) {
      stack.removeChild(stack.firstChild);
    }
    window.setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 4500);
  }

  function setSectionStatus(node, msg, isError) {
    if (!node) return;
    if (!msg) {
      node.className = 'section-status-bar hidden';
      node.textContent = '';
      return;
    }
    node.textContent = msg;
    node.className = `section-status-bar ${isError ? 'section-status-err' : 'section-status-ok'}`;
  }

  function buildProgressTrack(pct) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    return el('div', { className: 'progress-track', role: 'progressbar', 'aria-valuenow': clamped, 'aria-valuemin': 0, 'aria-valuemax': 100 }, [
      el('div', { className: 'progress-fill', style: { width: `${clamped}%` } }),
    ]);
  }

  function buildChecklistPanel(title, subtitle, items, onToggle) {
    let showCompleted = false;
    const progressBadge = pill('', 'emerald');
    const toggleCompletedBtn = el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-sm',
    });
    const headerRight = el('div', { className: 'row-actions' }, [toggleCompletedBtn, progressBadge]);
    const banner = el('div', { className: 'ops-banner hidden' });
    const emptyState = el('div', {
      className: 'ops-banner ops-banner-ok hidden',
      text: 'All founder actions complete.',
    });

    const list = el('ul', { className: 'checklist-list' });
    const rowEntries = [];

    function syncChecklistVisibility() {
      const doneCount = items.filter((x) => x.done).length;
      const openCount = items.length - doneCount;
      progressBadge.textContent = `${doneCount} / ${items.length} Done`;

      if (doneCount > 0) {
        toggleCompletedBtn.classList.remove('hidden');
        toggleCompletedBtn.textContent = showCompleted
          ? `Hide completed (${doneCount})`
          : `Show completed (${doneCount})`;
        toggleCompletedBtn.setAttribute('aria-pressed', showCompleted ? 'true' : 'false');
      } else {
        showCompleted = false;
        toggleCompletedBtn.classList.add('hidden');
      }

      for (const entry of rowEntries) {
        const shouldHide = Boolean(entry.item.done) && !showCompleted;
        entry.li.classList.toggle('hidden', shouldHide);
      }

      const allCompleteHidden = items.length > 0 && openCount === 0 && !showCompleted;
      emptyState.classList.toggle('hidden', !allCompleteHidden);
      list.classList.toggle('hidden', allCompleteHidden);
    }

    toggleCompletedBtn.addEventListener('click', function () {
      showCompleted = !showCompleted;
      syncChecklistVisibility();
    });

    for (const item of items) {
      const statusSpan = el('span', { className: 'mono subtle', text: item.updatedAt ? 'Saved' : '' });
      const checkbox = el('input', {
        type: 'checkbox',
        className: 'checklist-checkbox',
        checked: Boolean(item.done),
        'aria-label': item.title,
      });
      const li = el('li', { className: `checklist-item${item.done ? ' is-done' : ''}` }, [
        checkbox,
        el('div', { style: { flex: '1', minWidth: '0' } }, [
          el('div', { className: 'row-actions' }, [
            el('span', { className: 'checklist-title', text: item.title }),
            categoryPill(item.category),
            statusSpan,
          ]),
          item.description
            ? el('div', { className: 'muted', style: { marginTop: '0.2rem', fontSize: '0.81rem' }, text: item.description })
            : null,
          item.note
            ? el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `Note: ${item.note}` })
            : null,
          item.actionUrl
            ? el('div', { style: { marginTop: '0.28rem' } }, [
                extLink('Open Action ↗', item.actionUrl, 'mono'),
              ])
            : null,
        ]),
      ]);

      checkbox.addEventListener('change', async function () {
        const nextDone = Boolean(checkbox.checked);
        checkbox.disabled = true;
        li.classList.toggle('is-done', nextDone);
        statusSpan.textContent = 'Saving...';
        try {
          await onToggle(item.id, nextDone);
          item.done = nextDone;
          statusSpan.textContent = 'Saved';
          banner.className = 'ops-banner hidden';
          syncChecklistVisibility();
        } catch (err) {
          checkbox.checked = !nextDone;
          li.classList.toggle('is-done', !nextDone);
          statusSpan.textContent = 'Failed';
          banner.textContent = 'Save failed: ' + (err.message || String(err));
          banner.className = 'ops-banner ops-banner-err';
          syncChecklistVisibility();
        } finally {
          checkbox.disabled = false;
        }
      });

      rowEntries.push({ item, li });
      list.appendChild(li);
    }

    syncChecklistVisibility();
    return buildSectionPanel(title, subtitle, headerRight, [banner, emptyState, list]);
  }

  function categoryPill(cat) {
    if (cat === 'launch') return pill('launch', 'emerald');
    if (cat === 'billing') return pill('billing', 'cyan');
    if (cat === 'security') return pill('security', 'amber');
    return pill(cat || 'growth');
  }

  function buildMilestonesAndLinksPanel(title, subtitle, rightPill, milestones, links) {
    const grid = el(
      'div',
      { className: 'milestone-grid' },
      milestones.map((m) => {
        const card = el('div', { className: `milestone-card${m.reached ? ' reached' : ''}` }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem' } }, [
            el('strong', { style: { fontSize: '0.85rem' } }, [el('span', { text: m.title }), makeTipBadge()]),
            pill(m.badge, m.reached ? 'emerald' : ''),
          ]),
          el('p', { className: 'subtle', style: { margin: '0.35rem 0 0' }, text: m.detail }),
        ]);
        applyTip(
          card,
          m.tip || `${m.detail} Status: ${m.reached ? 'Threshold reached' : `In progress (${m.badge})`}.`,
          m.title,
        );
        return card;
      }),
    );

    const linksWrap = el('div', { className: 'divider-top' }, [
      el('div', { className: 'kpi-label', style: { marginBottom: '0.55rem' }, text: 'Quick Operator Links' }),
      el(
        'div',
        { className: 'ops-links' },
        links.map((l) => extLink(`${l.label} ↗`, l.href, 'btn btn-sm')),
      ),
    ]);

    return buildSectionPanel(title, subtitle, rightPill, [grid, linksWrap]);
  }

  function buildExplainerCinemaPanel(appId, title, tagline) {
    const cfg = Object.prototype.hasOwnProperty.call(EXPLAINER_CONFIG, appId)
      ? EXPLAINER_CONFIG[appId]
      : null;
    if (!cfg) return el('div', { className: 'hidden' });

    const resolvedTitle = title || cfg.title;
    const resolvedTagline = tagline || cfg.tagline;
    const explainerPath = cfg.path;
    const frameId = `explainer-frame-wrap-${appId}`;

    let collapsed = state.explainerCollapsed[appId] !== false;
    let theater = !collapsed && Boolean(state.explainerTheater[appId]);

    const iframe = el('iframe', {
      className: 'explainer-iframe',
      title: `${resolvedTitle} — Interactive HTML Explainer Video`,
      sandbox: 'allow-scripts allow-same-origin',
      allow: 'fullscreen',
      allowfullscreen: '',
      referrerpolicy: 'no-referrer',
    });
    if (!collapsed) {
      iframe.src = explainerPath;
    }

    const frameWrap = el(
      'div',
      {
        id: frameId,
        className: `explainer-frame-wrap${collapsed ? ' hidden' : ''}`,
      },
      [iframe],
    );

    const panel = el('section', {
      className: `explainer-panel${theater ? ' is-theater' : ''}${collapsed ? ' is-collapsed' : ''}`,
      'data-explainer-app': appId,
      'aria-label': `${resolvedTitle} Cinema Deck`,
    });

    const theaterBtn = applyTip(
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: theater ? 'Exit Theater' : 'Expand Theater',
        'aria-pressed': theater ? 'true' : 'false',
      }),
      'Expands this interactive product explainer into wide theater mode inside the tab.',
      'Theater View',
    );

    const openTabLink = applyTip(
      el('a', {
        href: explainerPath,
        target: '_blank',
        rel: 'noopener noreferrer',
        className: 'btn btn-sm btn-cyan',
        text: 'Open in New Tab ↗',
      }),
      'Opens the standalone interactive HTML5 product explainer in a separate full-screen browser tab.',
      'Standalone Explainer',
    );

    const collapseBtn = applyTip(
      el('button', {
        type: 'button',
        className: 'btn btn-sm btn-primary',
        text: collapsed ? 'Show Video' : 'Collapse Video',
        'aria-expanded': collapsed ? 'false' : 'true',
        'aria-controls': frameId,
      }),
      'Shows or collapses the interactive product walkthrough video (collapsed by default to keep telemetry fast).',
      'Toggle Explainer',
    );

    function syncCinemaUi() {
      state.explainerCollapsed[appId] = collapsed;
      state.explainerTheater[appId] = theater;
      panel.classList.toggle('is-collapsed', collapsed);
      panel.classList.toggle('is-theater', theater && !collapsed);
      frameWrap.classList.toggle('hidden', collapsed);
      if (!collapsed) {
        if (iframe.getAttribute('src') !== explainerPath) {
          iframe.setAttribute('src', explainerPath);
        }
      } else if (iframe.hasAttribute('src')) {
        iframe.removeAttribute('src');
      }
      theaterBtn.textContent = theater && !collapsed ? 'Exit Theater' : 'Expand Theater';
      theaterBtn.setAttribute('aria-pressed', theater && !collapsed ? 'true' : 'false');
      collapseBtn.textContent = collapsed ? 'Show Video' : 'Collapse Video';
      collapseBtn.className = collapsed ? 'btn btn-sm btn-primary' : 'btn btn-sm';
      collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }

    theaterBtn.addEventListener('click', function () {
      if (collapsed) {
        collapsed = false;
        theater = true;
      } else {
        theater = !theater;
      }
      syncCinemaUi();
    });

    collapseBtn.addEventListener('click', function () {
      collapsed = !collapsed;
      if (collapsed) theater = false;
      syncCinemaUi();
    });

    const header = el('div', { className: 'explainer-header' }, [
      el('div', { className: 'explainer-meta' }, [
        el('div', { className: 'explainer-title-row' }, [
          el('h2', { text: resolvedTitle }),
          pill('Interactive HTML Explainer Video', 'emerald', true),
          pill('5 Scenes · Layman & Tech', 'cyan'),
        ]),
        el('div', { className: 'subtle', text: resolvedTagline }),
      ]),
      el('div', { className: 'explainer-controls' }, [
        theaterBtn,
        openTabLink,
        collapseBtn,
      ]),
    ]);

    panel.appendChild(header);
    panel.appendChild(frameWrap);
    return panel;
  }

  // -------------------------------------------------------------------------
  // Auth, Gateway Client & Routing
  // -------------------------------------------------------------------------

  function resolveInitialTab() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '').trim().toLowerCase();
    return TABS.includes(raw) ? raw : 'cra-switch';
  }

  function getGatewayUrl() {
    const isLocalHost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLocalHost) {
      const saved = sessionStorage.getItem(STORAGE_GATEWAY);
      if (saved && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(saved)) {
        return saved.replace(/\/+$/, '');
      }
    }
    return DEFAULT_GATEWAY;
  }

  function getSessionToken() {
    return sessionStorage.getItem(STORAGE_TOKEN) || '';
  }

  function setGlobalBanner(msg, isError) {
    const b = document.getElementById('global-banner');
    if (!b) return;
    if (!msg) {
      b.className = 'ops-banner hidden';
      b.textContent = '';
      return;
    }
    b.textContent = msg;
    b.className = `ops-banner ${isError ? 'ops-banner-err' : 'ops-banner-ok'}`;
  }

  function setGateBanner(msg, isError) {
    const b = document.getElementById('gate-banner');
    if (!b) return;
    if (!msg) {
      b.className = 'ops-banner hidden';
      b.textContent = '';
      return;
    }
    b.textContent = msg;
    b.className = `ops-banner ${isError ? 'ops-banner-err' : 'ops-banner-ok'}`;
  }

  function lockConsole(reason, isErr) {
    sessionStorage.removeItem(STORAGE_TOKEN);
    state.session = null;
    state.portfolio = null;
    state.tabData = Object.create(null);
    document.getElementById('command-app').classList.add('hidden');
    document.getElementById('auth-gate').classList.remove('hidden');
    clearEl(document.getElementById('tab-viewport'));
    if (reason) setGateBanner(reason, Boolean(isErr));
  }

  async function apiFetch(path, options) {
    const token = getSessionToken();
    const headers = {
      accept: 'application/json',
      ...((options && options.headers) || {}),
    };
    if (token) headers.authorization = `Bearer ${token}`;
    if (options && options.body && !headers['content-type']) {
      headers['content-type'] = 'application/json';
    }

    const res = await fetch(`${getGatewayUrl()}${path}`, {
      method: (options && options.method) || 'GET',
      headers,
      body: options && options.body,
    });

    if (res.status === 401 && path !== '/api/auth/login') {
      lockConsole('Operator session expired or was revoked. Please authenticate again.', true);
      throw new Error('Unauthorized');
    }

    if (options && options.rawText) {
      const text = await res.text();
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return text;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.message || `Request failed (HTTP ${res.status})`);
    }
    return data;
  }

  async function downloadCsv(path, filename) {
    try {
      const csvText = await apiFetch(path, { method: 'GET', rawText: true });
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setGlobalBanner(`Downloaded ${filename}.`, false);
    } catch (err) {
      setGlobalBanner(`CSV download failed: ${err.message}`, true);
    }
  }

  // -------------------------------------------------------------------------
  // Portfolio Strip & Tab Management
  // -------------------------------------------------------------------------

  async function refreshPortfolio() {
    try {
      const data = await apiFetch('/api/portfolio');
      state.portfolio = data;
      const totalApps = Number(data.totalApps || TABS.length);
      document.getElementById('pf-mrr').textContent = formatUsd(data.combinedMrrUsd);
      document.getElementById('pf-arr').textContent = `ARR ${formatUsd(data.combinedArrUsd)} across ${totalApps} apps`;
      document.getElementById('pf-units').textContent = String(data.totalActiveUnits ?? 0);
      document.getElementById('pf-health').textContent = `${data.healthyApps} / ${totalApps}`;
      document.getElementById('pf-alerts').textContent = String(data.totalAlerts ?? 0);
      document.getElementById('pf-updated').textContent = `Snapshot: ${shortTime(data.generatedAt)}`;

      const statusPill = document.getElementById('global-status-pill');
      clearEl(statusPill);
      if (data.healthyApps === totalApps && data.totalAlerts === 0) {
        statusPill.className = 'pill pill-emerald';
        statusPill.appendChild(el('span', { className: 'dot dot-emerald' }));
        statusPill.appendChild(document.createTextNode(`All ${totalApps} Systems Nominal`));
      } else if (data.healthyApps < totalApps) {
        statusPill.className = 'pill pill-amber';
        statusPill.appendChild(el('span', { className: 'dot dot-amber' }));
        statusPill.appendChild(document.createTextNode(`${data.healthyApps}/${totalApps} Nominal`));
      } else {
        statusPill.className = 'pill pill-crimson';
        statusPill.appendChild(el('span', { className: 'dot dot-crimson' }));
        statusPill.appendChild(document.createTextNode(`${data.totalAlerts} Active Alerts`));
      }

      for (const app of data.apps || []) {
        const dot = document.querySelector(`[data-tab-dot="${app.id}"]`);
        if (dot) {
          dot.className =
            app.status === 'nominal'
              ? 'dot dot-emerald'
              : app.status === 'attention'
                ? 'dot dot-crimson'
                : app.status === 'paused' || app.status === 'archived'
                  ? 'dot dot-muted'
                  : 'dot dot-amber';
        }
      }
    } catch (err) {
      if (err.message !== 'Unauthorized') {
        setGlobalBanner(`Portfolio rollup error: ${err.message}`, true);
      }
    }
  }

  function updateTabSelectionUi(tabId) {
    document.querySelectorAll('.app-tab').forEach((btn) => {
      const selected = btn.getAttribute('data-tab') === tabId;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
  }

  async function selectTab(tabId, forceReload) {
    if (!TABS.includes(tabId)) tabId = 'cra-switch';
    state.activeTab = tabId;
    if (window.location.hash !== `#${tabId}`) {
      window.history.replaceState(null, '', `#${tabId}`);
    }
    updateTabSelectionUi(tabId);
    await loadAndRenderActiveTab(Boolean(forceReload));
  }

  function renderLifecycleNoticeTab(viewport, tab, life) {
    const isPaused = life.status === 'paused';
    const titleMap = {
      'merge-notary': 'MergeNotary',
      'limit-guard': 'Limit Guard',
      'nhi-as-code': 'NHI As Code',
      blastdrum: 'Blastdrum',
    };
    const appName = titleMap[tab] || tab;
    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: `${appName} · ${life.label}` }),
            pill(isPaused ? 'PAUSED' : 'ARCHIVED', isPaused ? 'amber' : ''),
          ]),
          el('div', { className: 'muted', text: life.note }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: 'Go to CRA Switch (Active)',
            onClick: () => selectTab('cra-switch', false),
          }),
        ]),
      ]),
    );
    viewport.appendChild(
      buildSectionPanel(
        'Path A Portfolio Status',
        'Executive Board Directive (2026-12-01) — Zero dead polling against paused/decommissioned workers',
        pill('0% Dev Allocation', isPaused ? 'amber' : ''),
        [
          el('div', {
            className: 'ops-banner',
            text: isPaused
              ? `${appName} is currently paused. Live telemetry polling is disabled to conserve focus and resources on CRA Switch (primary) and AuditBinder (passive option).`
              : `${appName} has been decommissioned and archived. No upstream worker requests or cron jobs run for this product.`,
          }),
        ],
      ),
    );
    const exp = EXPLAINER_CONFIG[tab];
    if (exp) {
      viewport.appendChild(buildExplainerCinemaPanel(tab, exp.title, exp.tagline));
    }
  }

  async function loadAndRenderActiveTab(forceReload, opts) {
    const tab = state.activeTab;
    const preserveScroll = Boolean(opts && opts.preserveScroll);
    const viewport = document.getElementById('tab-viewport');
    const savedScrollY = preserveScroll ? window.scrollY : 0;

    const life = APP_LIFECYCLE[tab];
    if (life && life.status !== 'active') {
      clearEl(viewport);
      renderLifecycleNoticeTab(viewport, tab, life);
      return;
    }

    if (!preserveScroll) {
      clearEl(viewport);
      viewport.appendChild(
        el('div', { className: 'panel subtle mono', text: `Loading ${tab} control plane...` }),
      );
    }

    try {
      let data = state.tabData[tab];
      if (!data || forceReload) {
        data = await apiFetch(`/api/apps/${tab}/summary`);
        state.tabData[tab] = data;
      }

      const preRenderScrollY = preserveScroll ? window.scrollY : savedScrollY;
      clearEl(viewport);
      if (tab === 'change-guard') {
        renderForgeTab(viewport, tab, data);
      } else if (tab === 'cra-switch') {
        renderCraSwitchTab(viewport, data);
      }
      if (preserveScroll) {
        window.requestAnimationFrame(() => window.scrollTo(0, preRenderScrollY));
      }
    } catch (err) {
      if (err.message === 'Unauthorized') return;
      if (preserveScroll) {
        showToast(`Unable to refresh ${tab}: ${err.message || String(err)}`, true);
        return;
      }
      clearEl(viewport);
      viewport.appendChild(
        el('article', { className: 'panel' }, [
          el('h2', { text: `Unable to load ${tab}` }),
          el('div', { className: 'ops-banner ops-banner-err', style: { marginTop: '0.75rem' }, text: err.message || String(err) }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: 'Retry',
            onClick: () => loadAndRenderActiveTab(true),
          }),
        ]),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Tabs 1 & 2: Change Guard & Limit Guard (Atlassian Forge)
  // -------------------------------------------------------------------------

  function renderForgeTab(viewport, appId, data) {
    const p = data.profile;
    const m = data.metrics;
    const checklist = data.checklist || [];
    const mrrUsd = Number(m.mrr_cents || 0) / 100;
    const arrUsd = Number(m.arr_cents || 0) / 100;
    const actionBanner = el('div', { className: 'ops-banner hidden' });

    const syncBtn = applyTip(el('button', {
      type: 'button',
      className: 'btn btn-cyan btn-sm',
      text: 'Sync Marketplace API',
      onClick: async () => {
        syncBtn.disabled = true;
        syncBtn.textContent = 'Syncing...';
        try {
          const res = await apiFetch(`/api/apps/${appId}/sync-marketplace`, { method: 'POST', body: '{}' });
          data.metrics = res.metrics;
          actionBanner.textContent = 'Synced live license metrics from Atlassian Marketplace Vendor API.';
          actionBanner.className = 'ops-banner ops-banner-ok';
          await refreshPortfolio();
          const savedY = window.scrollY;
          renderForgeTab(viewport, appId, data);
          window.requestAnimationFrame(() => window.scrollTo(0, savedY));
          showToast(`Synced ${p.name} license metrics from Atlassian Marketplace.`, false);
        } catch (err) {
          actionBanner.textContent = err.message || String(err);
          actionBanner.className = 'ops-banner ops-banner-err';
          showToast(err.message || String(err), true);
        } finally {
          syncBtn.disabled = false;
          syncBtn.textContent = 'Sync Marketplace API';
        }
      },
    }), 'Calls the Atlassian Marketplace Vendor REST API v2 from the Perseus gateway to sync active installs, evaluations, and paid licenses into D1.', 'Sync Marketplace API');

    const probeBtn = applyTip(el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Probe Live Docs & Support',
      onClick: async () => {
        probeBtn.disabled = true;
        probeBtn.textContent = 'Probing...';
        try {
          const res = await apiFetch(`/api/apps/${appId}/probe`, { method: 'POST', body: '{}' });
          state.forgeProbes[appId] = res;
          const savedY = window.scrollY;
          renderForgeTab(viewport, appId, data);
          window.requestAnimationFrame(() => window.scrollTo(0, savedY));
          showToast(`Probed live docs & support endpoints for ${p.name}.`, false);
        } catch (err) {
          actionBanner.textContent = `Probe failed: ${err.message}`;
          actionBanner.className = 'ops-banner ops-banner-err';
          showToast(`Probe failed: ${err.message}`, true);
        } finally {
          probeBtn.disabled = false;
          probeBtn.textContent = 'Probe Live Docs & Support';
        }
      },
    }), 'Runs live HTTP GET probes against your public Docs, Privacy Policy, EULA, and Atlassian Support Portal URLs to verify they all return HTTP 200.', 'Probe Public Endpoints');

    clearEl(viewport);
    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: `${p.name} · Atlassian Forge Command` }),
            applyTip(pill('Runs on Atlassian', 'emerald', true), '100% Atlassian Forge architecture: strictly read-only OAuth scopes, zero external egress, and tenant-isolated Forge SQL storage.', 'Runs on Atlassian'),
            applyTip(pill(data.marketplaceApiConfigured ? 'MP API Connected' : 'Manual / Ledger Mode', data.marketplaceApiConfigured ? 'cyan' : 'amber'), data.marketplaceApiConfigured ? 'Atlassian Marketplace Vendor API secrets are configured for 1-click live license syncing.' : 'Using the manual D1 metrics ledger below until Atlassian Vendor API secrets are added to perseus-admin-gateway.', 'Marketplace Sync Mode'),
          ]),
          el('div', { className: 'muted', text: p.subtitle }),
          el('div', { className: 'subtle mono', style: { marginTop: '0.3rem' }, text: `${p.forgeAppId} · ${p.runtime}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          probeBtn,
          syncBtn,
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Refresh',
            onClick: () => loadAndRenderActiveTab(true),
          }),
        ]),
      ]),
    );

    viewport.appendChild(actionBanner);

    // KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(
          'Estimated MRR',
          formatUsd(mrrUsd),
          'kpi-emerald',
          `ARR ${formatUsd(arrUsd)} · Source: ${m.source || 'manual'}`,
        ),
        buildKpiCard(
          'Active Installations',
          m.active_installs,
          'kpi-cyan',
          `${m.evaluations} active evals · ${m.paid_licenses} paid licenses`,
        ),
        buildKpiCard(
          'Marketplace Rating',
          m.marketplace_rating !== null && m.marketplace_rating !== undefined ? `${m.marketplace_rating} / 4.0` : 'Pending',
          'kpi-amber',
          `${m.review_count || 0} Marketplace review(s)`,
        ),
        buildKpiCard(
          'Forge Release & Support',
          `v${m.forge_version || '1.0.0'}`,
          m.support_open_tickets > 0 ? 'kpi-amber' : '',
          `${m.support_open_tickets || 0} open support ticket(s) · ${p.retentionDays}d retention`,
        ),
      ]),
    );

    // Editable KPI & Release Snapshot Form + Live Endpoint Probes
    const fInstalls = el('input', { className: 'input', type: 'number', min: 0, value: m.active_installs });
    const fEvals = el('input', { className: 'input', type: 'number', min: 0, value: m.evaluations });
    const fPaid = el('input', { className: 'input', type: 'number', min: 0, value: m.paid_licenses });
    const fMrr = el('input', { className: 'input', type: 'number', min: 0, step: '0.01', value: mrrUsd });
    const fVersion = el('input', { className: 'input', type: 'text', value: m.forge_version || '1.0.0' });
    const fRating = el('input', {
      className: 'input',
      type: 'number',
      min: 0,
      max: 4,
      step: '0.1',
      value: m.marketplace_rating ?? '',
      placeholder: '0.0 - 4.0',
    });
    const fReviews = el('input', { className: 'input', type: 'number', min: 0, value: m.review_count || 0 });
    const fTickets = el('input', { className: 'input', type: 'number', min: 0, value: m.support_open_tickets || 0 });
    const fNotes = el('input', { className: 'input', type: 'text', value: m.notes || '', placeholder: 'Release notes, review status, or partner pipeline...' });
    const saveBanner = el('div', { className: 'ops-banner hidden' });
    const saveBtn = el('button', { type: 'submit', className: 'btn btn-primary btn-sm', text: 'Save Snapshot to D1' });

    const metricsForm = el(
      'form',
      {
        style: { display: 'grid', gap: '0.75rem' },
        onSubmit: async (ev) => {
          ev.preventDefault();
          saveBtn.disabled = true;
          saveBtn.textContent = 'Saving...';
          try {
            const res = await apiFetch(`/api/apps/${appId}/metrics`, {
              method: 'POST',
              body: JSON.stringify({
                activeInstalls: Number(fInstalls.value),
                evaluations: Number(fEvals.value),
                paidLicenses: Number(fPaid.value),
                mrrUsd: Number(fMrr.value),
                forgeVersion: fVersion.value.trim(),
                marketplaceRating: fRating.value.trim() === '' ? null : Number(fRating.value),
                reviewCount: Number(fReviews.value),
                supportOpenTickets: Number(fTickets.value),
                notes: fNotes.value.trim(),
              }),
            });
            data.metrics = res.metrics;
            await refreshPortfolio();
            renderForgeTab(viewport, appId, data);
            setGlobalBanner(`Saved ${p.name} snapshot to Cloudflare D1.`, false);
          } catch (err) {
            saveBanner.textContent = err.message || String(err);
            saveBanner.className = 'ops-banner ops-banner-err';
          } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save Snapshot to D1';
          }
        },
      },
      [
        saveBanner,
        el('div', { className: 'grid-4' }, [
          el('div', null, [el('label', { className: 'field-label', text: 'Active Installs' }), fInstalls]),
          el('div', null, [el('label', { className: 'field-label', text: 'Evaluations' }), fEvals]),
          el('div', null, [el('label', { className: 'field-label', text: 'Paid Licenses' }), fPaid]),
          el('div', null, [el('label', { className: 'field-label', text: 'MRR (USD)' }), fMrr]),
        ]),
        el('div', { className: 'grid-4' }, [
          el('div', null, [el('label', { className: 'field-label', text: 'Forge Version' }), fVersion]),
          el('div', null, [el('label', { className: 'field-label', text: 'Rating (0-4)' }), fRating]),
          el('div', null, [el('label', { className: 'field-label', text: 'Review Count' }), fReviews]),
          el('div', null, [el('label', { className: 'field-label', text: 'Open Tickets' }), fTickets]),
        ]),
        el('div', { className: 'form-inline' }, [
          el('div', { className: 'field-grow' }, [el('label', { className: 'field-label', text: 'Operator Notes' }), fNotes]),
          saveBtn,
        ]),
      ],
    );

    const probeResult = state.forgeProbes[appId];
    const probeRows = probeResult
      ? probeResult.probes.map((pr) => [
          el('strong', { text: pr.label }),
          pr.ok ? pill(`HTTP ${pr.status}`, 'emerald') : pill(pr.status ? `HTTP ${pr.status}` : 'ERR', 'crimson'),
          el('span', { className: 'mono', text: `${pr.latencyMs}ms` }),
          extLink(pr.url, pr.url, 'mono subtle wrap-anywhere'),
        ])
      : [];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Marketplace KPI & Release Ledger',
          `Persisted in perseus-admin-db · Last updated: ${shortTime(m.updated_at)}`,
          pill(m.source || 'manual', 'cyan'),
          metricsForm,
        ),
        buildSectionPanel(
          'Live Documentation & Support Health',
          probeResult
            ? `Last probed: ${shortTime(probeResult.checkedAt)}`
            : 'Click "Probe Live Docs & Support" to verify public Atlassian Marketplace legal/support URLs.',
          probeResult
            ? pill(probeResult.probes.every((x) => x.ok) ? 'ALL 200 OK' : 'CHECK REQUIRED', probeResult.probes.every((x) => x.ok) ? 'emerald' : 'crimson')
            : pill('IDLE'),
          buildTable(
            ['Endpoint', 'Status', 'Latency', 'URL'],
            probeRows,
            'No probe executed this session yet.',
          ),
        ),
      ]),
    );

    // Checklist + Milestones & Quick Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const milestones = [
      {
        title: 'Runs on Atlassian Ready',
        reached: launchDone === launchTotal && launchTotal > 0,
        badge: launchDone === launchTotal ? 'READY' : `${launchDone}/${launchTotal} Launch`,
        detail: p.architecture,
      },
      {
        title: 'First Paid Marketplace Org',
        reached: m.paid_licenses >= 1,
        badge: m.paid_licenses >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${m.paid_licenses} paid license(s) · ${formatUsd(mrrUsd)}/mo MRR.`,
      },
      {
        title: '50+ Active Jira Cloud Sites',
        reached: m.active_installs >= 50,
        badge: `${m.active_installs}/50`,
        detail: `${m.evaluations} active evaluation(s) in pipeline.`,
      },
      {
        title: 'Marketplace API Live Sync',
        reached: Boolean(data.marketplaceApiConfigured),
        badge: data.marketplaceApiConfigured ? 'LIVE' : 'STANDBY',
        detail: 'Auto-sync Paid via Atlassian licenses via Vendor REST API v2.',
      },
    ];

    const quickLinks = [
      ...(m.marketplace_url && m.marketplace_url !== p.marketplaceVendorUrl
        ? [{ label: 'Live Marketplace Listing', href: m.marketplace_url }]
        : []),
      { label: 'Atlassian Dev Console', href: p.developerConsoleUrl },
      { label: 'Marketplace Vendor Portal', href: p.marketplaceVendorUrl },
      { label: 'Support Portal', href: p.supportUrl },
      { label: 'Public Docs', href: p.docsUrl },
      { label: 'Privacy Policy', href: p.privacyUrl },
      { label: 'EULA', href: p.eulaUrl },
      { label: 'GitHub Repository', href: p.repoUrl },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          `${p.name} Founder Execution Checklist`,
          'Persisted live in Cloudflare D1 (perseus_checklists)',
          checklist,
          (id, done) =>
            apiFetch(`/api/apps/${appId}/checklist/toggle`, {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          'Vendor Milestones & Operator Links',
          p.pricingSummary,
          pill(`Retention ${p.retentionDays}d`, 'violet'),
          milestones,
          quickLinks,
        ),
      ]),
    );

    // Controls / Limits Matrix + Pricing Tiers (with Interactive Graduated Estimator on Change Guard)
    const matrixTitle =
      appId === 'change-guard'
        ? '6 Deterministic Compliance Controls'
        : '11 Enforced Jira Cloud Configuration Limits';

    const pricingBody = [
      buildTable(
        ['User Tier Band', 'Pricing'],
        p.pricingTiers.map((t) => [el('span', { className: 'mono', text: t.band }), el('strong', { className: 'mono', text: t.price })]),
      ),
    ];

    if (appId === 'change-guard') {
      const seatsInput = el('input', { className: 'input', type: 'number', min: 1, max: 50000, value: 250 });
      const multiChk = el('input', { type: 'checkbox', className: 'checklist-checkbox' });
      const partnerChk = el('input', { type: 'checkbox', className: 'checklist-checkbox' });
      const estOut = el('div', { className: 'ops-banner ops-banner-ok mono', style: { marginTop: '0.65rem', marginBottom: '0' } });

      function recalcChangeGuardPricing() {
        const users = Math.max(1, Number.parseInt(seatsInput.value, 10) || 0);
        let gross = 0;
        const bands = [
          [10, 0],
          [90, 2.25],
          [150, 1.5],
          [750, 1.0],
          [1500, 0.6],
          [2500, 0.35],
          [Infinity, 0.2],
        ];
        let rem = users;
        for (const [cap, rate] of bands) {
          if (rem <= 0) break;
          const take = Math.min(rem, cap);
          gross += take * rate;
          rem -= take;
        }
        if (multiChk.checked) gross *= 1.5;
        if (partnerChk.checked) gross *= 0.8;
        const netVendor = gross * 0.85; // After 15% Atlassian Marketplace fee
        estOut.textContent = `${users.toLocaleString()} seats -> Gross ${formatUsd(gross)}/mo (${formatUsd(gross * 12)}/yr) · Est. Net Vendor (85%): ${formatUsd(netVendor)}/mo`;
      }
      seatsInput.addEventListener('input', recalcChangeGuardPricing);
      multiChk.addEventListener('change', recalcChangeGuardPricing);
      partnerChk.addEventListener('change', recalcChangeGuardPricing);
      recalcChangeGuardPricing();

      pricingBody.push(
        el('div', { className: 'divider-top' }, [
          el('div', { className: 'kpi-label', style: { marginBottom: '0.5rem' }, text: 'Interactive Graduated Seat & Revenue Estimator' }),
          el('div', { className: 'form-inline' }, [
            el('div', { style: { width: '130px' } }, [el('label', { className: 'field-label', text: 'Jira Seats' }), seatsInput]),
            el('label', { className: 'row-actions subtle', style: { cursor: 'pointer', paddingBottom: '0.45rem' } }, [multiChk, 'Multi-Instance (1.5×)']),
            el('label', { className: 'row-actions subtle', style: { cursor: 'pointer', paddingBottom: '0.45rem' } }, [partnerChk, 'Partner Discount (-20%)']),
          ]),
          estOut,
        ]),
      );
    }

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          matrixTitle,
          p.architecture,
          pill(`${p.highlights.length} Guardrails`, 'emerald'),
          buildTable(
            ['Control / Guardrail', 'Scope / Limit', 'Behavior'],
            p.highlights.map((h) => [
              el('strong', { text: h.label }),
              pill(h.scope || 'Forge', 'cyan'),
              el('span', { className: 'subtle', text: h.detail }),
            ]),
          ),
        ),
        buildSectionPanel(
          'Atlassian Cloud Pricing Schedule',
          'Paid via Atlassian Marketplace · Graduated Cloud User Tiers',
          pill('Licensing Enabled', 'cyan'),
          pricingBody,
        ),
      ]),
    );

    // Unique Forge Architecture Specs + Copyable CLI Runbook
    const uniqueSpecs = p.uniqueSpecs || [];
    const runbookCmds = p.runbookCommands || [];
    if (uniqueSpecs.length > 0 || runbookCmds.length > 0) {
      viewport.appendChild(
        el('section', { className: 'grid-2' }, [
          buildSectionPanel(
            `${p.name} Architecture & Artifacts`,
            'Tenant-isolated Forge SQL · Zero external egress',
            pill('Pure Forge', 'emerald'),
            buildTable(
              ['Capability', 'Specification'],
              uniqueSpecs.map((s) => [el('strong', { text: s.label }), el('span', { className: 'subtle', text: s.detail })]),
            ),
          ),
          buildSectionPanel(
            `${p.name} Forge CLI Operations Runbook`,
            'One-click copy commands for lint, test, staging & production deploy',
            pill('nodejs22.x', 'violet'),
            buildTable(
              ['Operation', 'Command', 'Copy'],
              runbookCmds.map((cmd) => {
                const cBtn = el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Copy',
                  onClick: () => copyWithFeedback(cmd.command, cBtn),
                });
                return [
                  el('strong', { text: cmd.label }),
                  el('code', { className: 'subtle wrap-anywhere', text: cmd.command }),
                  cBtn,
                ];
              }),
            ),
          ),
        ]),
      );
    }

    const forgeExplainer = EXPLAINER_CONFIG[appId];
    if (forgeExplainer) {
      viewport.appendChild(
        buildExplainerCinemaPanel(appId, forgeExplainer.title, forgeExplainer.tagline),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Tab 3: CRA Switch (100% Feature Parity with retired craswitch.dev/admin)
  // -------------------------------------------------------------------------

  function renderCraSwitchTab(viewport, data) {
    const k = data.kpis || {};
    const feeds = data.feeds || [];
    const checklist = data.checklist || [];
    const openAlerts = data.openAlerts || [];
    const advisoryDrafts = data.gtmAdvisoryDrafts || [];
    const prospects = data.gtmProspects || [];
    const waitlist = data.craFileWaitlist || {};
    const hitlQueue = data.hitlQueue || [];
    const evidenceExports = data.evidenceExports || [];
    const installations = data.installations || [];
    const billingEvents = data.billingEvents || [];

    const publicRepos = Math.max(0, Number(k.totalRepos || 0) - Number(k.privateRepos || 0));
    const installPct = Math.min(100, Math.round((Number(k.totalInstallations || 0) / 100) * 100));
    const confirmedCount = openAlerts.filter((a) => a.triageState === 'confirmed_exploited' || Boolean(a.confirmedAt)).length;
    const triageCount = Math.max(openAlerts.length - confirmedCount, Number(k.openAlertsCount || 0) - confirmedCount);
    const hasFeedErr = feeds.some((f) => !f.ok);
    const canaryFailed = data.latestCanary && !data.latestCanary.ok;

    const statusNode =
      canaryFailed || hasFeedErr || Number(k.openAlertsCount || 0) > 0
        ? pill(
            `Attention (${canaryFailed ? 'Canary Fail' : hasFeedErr ? 'Feed Error' : `${k.openAlertsCount} KEV`})`,
            'crimson',
            true,
          )
        : !data.latestCanary
          ? pill('Awaiting Canary', 'amber', true)
          : pill('All Systems Nominal', 'emerald', true);

    const opsBanner = el('div', { className: 'ops-banner hidden' });

    const pollBtn = applyTip(el('button', {
      type: 'button',
      className: 'btn btn-cyan btn-sm',
      text: 'Poll Feeds Now',
      onClick: async () => {
        pollBtn.disabled = true;
        pollBtn.textContent = 'Polling...';
        try {
          await apiFetch('/api/apps/cra-switch/poll-feeds', { method: 'POST', body: '{}' });
          showToast('CRA Switch exploit feeds polled successfully.', false);
          await loadAndRenderActiveTab(true, { preserveScroll: true });
        } catch (err) {
          opsBanner.textContent = `Feed poll failed: ${err.message}`;
          opsBanner.className = 'ops-banner ops-banner-err';
          showToast(`Feed poll failed: ${err.message}`, true);
        } finally {
          pollBtn.disabled = false;
          pollBtn.textContent = 'Poll Feeds Now';
        }
      },
    }), 'Triggers an immediate manual sync of CISA KEV, ENISA EUVD, and OSV/GHSA feeds into CRA-Switch D1 (normally runs automatically every 15 minutes).', 'Poll Exploit Feeds');

    const canaryBtn = applyTip(el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Run Canary Now',
      onClick: async () => {
        canaryBtn.disabled = true;
        canaryBtn.textContent = 'Running...';
        try {
          const res = await apiFetch('/api/apps/cra-switch/run-canary', { method: 'POST', body: '{}' });
          showToast(`CRA Switch synthetic canary ${res.ok ? 'PASSED' : 'FAILED'}.`, !res.ok);
          await loadAndRenderActiveTab(true, { preserveScroll: true });
        } catch (err) {
          opsBanner.textContent = `Canary failed: ${err.message}`;
          opsBanner.className = 'ops-banner ops-banner-err';
          showToast(`Canary failed: ${err.message}`, true);
        } finally {
          canaryBtn.disabled = false;
          canaryBtn.textContent = 'Run Canary Now';
        }
      },
    }), 'Executes the 6-step synthetic canary (lockfile SBOM -> D1 index -> KEV/VEX match -> ENISA schema -> Ed25519 sign/verify -> R2 round-trip) without touching customer data.', 'Run Synthetic Canary');

    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: 'CRA Switch · EU CRA Command Center' }),
            statusNode,
          ]),
          el('div', { className: 'muted', text: `Live D1/R2 telemetry from ${data.appBaseUrl || 'https://craswitch.dev'} · Snapshot ${shortTime(data.generatedAt)}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          pollBtn,
          canaryBtn,
          el('button', { type: 'button', className: 'btn btn-sm', text: 'Refresh', onClick: () => loadAndRenderActiveTab(true, { preserveScroll: true }) }),
        ]),
      ]),
    );
    viewport.appendChild(opsBanner);

    const mcpAttr = data.mcpAttribution || {};

    // Executive KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(
          'Estimated MRR',
          formatUsd(k.mrrUsd || 0),
          'kpi-emerald',
          `Team×${k.teamPlanCount || 0} · Scale×${k.scalePlanCount || 0} · Org×${k.orgPlanCount || 0}`,
          el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `ARR ${formatUsd(k.arrUsd || 0)} · EU Residency (D1 + R2)` }),
        ),
        buildKpiCard(
          'Total Installations',
          k.totalInstallations || 0,
          '',
          `${k.activeInstallations || 0} active · ${k.paidInstallations || 0} paid · ${installPct}% to 100`,
          buildProgressTrack(installPct),
        ),
        buildKpiCard(
          'Monitored Repos',
          k.totalRepos || 0,
          'kpi-cyan',
          `Public: ${publicRepos} · Private: ${k.privateRepos || 0} · Feed items: ${k.totalExploitFeedItems || 0}`,
        ),
        buildKpiCard(
          'Open KEV Alerts',
          k.openAlertsCount || 0,
          confirmedCount > 0 ? 'kpi-crimson' : Number(k.openAlertsCount || 0) > 0 ? 'kpi-amber' : 'kpi-emerald',
          `4h Triage SLA: ${triageCount} · 24h Confirmed: ${confirmedCount}`,
        ),
      ]),
    );

    // Distribution Activity 5-Card Strip (live-updating value refs on approval actions)
    const loopAPending = advisoryDrafts.filter((d) => d.status === 'pending').length;
    const loopBQueued = prospects.filter((p) => p.status === 'queued_review').length;
    const activePreviewsCard = buildKpiCard('Active 7-Day Previews', data.activePreviewCount || 0, 'kpi-emerald', 'Clean buyer-proof links');
    const loopAPendingCard = buildKpiCard('Loop A Pending Drafts', loopAPending, loopAPending > 0 ? 'kpi-amber' : '', 'gtm_advisory_drafts');
    const loopBQueuedCard = buildKpiCard('Loop B Queued Leads', loopBQueued, loopBQueued > 0 ? 'kpi-amber' : '', 'US & UK Ltd/PLC');
    const suppressionCard = buildKpiCard('Permanent Suppressions', data.gtmSuppressionCount || 0, (data.gtmSuppressionCount || 0) > 0 ? 'kpi-crimson' : '', 'gtm_suppressions');

    const activePreviewsKpiVal = activePreviewsCard.querySelector('.kpi-value');
    const loopAPendingKpiVal = loopAPendingCard.querySelector('.kpi-value');
    const loopBQueuedKpiVal = loopBQueuedCard.querySelector('.kpi-value');
    const suppressionKpiVal = suppressionCard.querySelector('.kpi-value');

    function syncCraDistributionKpis() {
      const aPending = advisoryDrafts.filter((d) => d.status === 'pending').length;
      const bQueued = prospects.filter((p) => p.status === 'queued_review').length;
      const supCount = Number(data.gtmSuppressionCount || 0);
      const prevCount = Number(data.activePreviewCount || 0);
      if (loopAPendingKpiVal) {
        loopAPendingKpiVal.textContent = String(aPending);
        loopAPendingKpiVal.className = `kpi-value ${aPending > 0 ? 'kpi-amber' : 'kpi-emerald'}`;
      }
      if (loopBQueuedKpiVal) {
        loopBQueuedKpiVal.textContent = String(bQueued);
        loopBQueuedKpiVal.className = `kpi-value ${bQueued > 0 ? 'kpi-amber' : 'kpi-emerald'}`;
      }
      if (suppressionKpiVal) {
        suppressionKpiVal.textContent = String(supCount);
        suppressionKpiVal.className = `kpi-value ${supCount > 0 ? 'kpi-crimson' : ''}`.trim();
      }
      if (activePreviewsKpiVal) {
        activePreviewsKpiVal.textContent = String(prevCount);
      }
    }

    const distCards = [
      buildKpiCard('Published Advisories', data.advisoryCount || 0, 'kpi-cyan', 'Live /feed'),
      activePreviewsCard,
      ...(SHOW_LOOP_A_SOCIAL ? [loopAPendingCard] : []),
      loopBQueuedCard,
      suppressionCard,
    ];
    viewport.appendChild(
      el('section', { className: SHOW_LOOP_A_SOCIAL ? 'grid-5' : 'grid-4' }, distCards),
    );

    // Checklist + Milestones & Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const craMilestones = [
      {
        title: 'Marketplace Ready',
        reached: launchTotal > 0 && launchDone === launchTotal,
        badge: launchDone === launchTotal ? 'READY' : `${launchDone}/${launchTotal}`,
        detail: 'Complete launch checklist items & GitHub Marketplace submission.',
      },
      {
        title: 'First Paying Org',
        reached: Number(k.paidInstallations || 0) >= 1,
        badge: Number(k.paidInstallations || 0) >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${k.paidInstallations || 0} paid org(s) across Team ($49), Scale ($149), Org ($399).`,
      },
      {
        title: '100+ Installs · Verified Publisher',
        reached: Number(k.totalInstallations || 0) >= 100,
        badge: `${k.totalInstallations || 0}/100`,
        detail: 'Eligible for GitHub Marketplace Verified Publisher badge.',
      },
      {
        title: '$2k MRR · Legal / E&O Review',
        reached: Number(k.mrrUsd || 0) >= 2000,
        badge: `${formatUsd(k.mrrUsd || 0)} / $2k`,
        detail: 'Trigger formal EU CRA counsel & E&O insurance policy.',
      },
      {
        title: 'MCP Specifier Day-30 Gate (100+ Callers)',
        reached: Number(mcpAttr.uniqueFreeCallers30d || 0) >= 100,
        badge: `${Number(mcpAttr.uniqueFreeCallers30d || 0)}/100`,
        detail: `${mcpAttr.totalFreeCalls || 0} free calls · ${mcpAttr.oauthLinkings60d || 0} OAuth linkings · ${mcpAttr.paidConversions90d || 0} MCP conversions.`,
      },
      {
        title: 'Bet #2 · C2PA Clone Trigger',
        reached: Number(k.mrrUsd || 0) >= 2000 && Number(k.totalInstallations || 0) >= 100,
        badge: Number(k.mrrUsd || 0) >= 2000 && Number(k.totalInstallations || 0) >= 100 ? 'GREENLIGHT' : 'QUEUED',
        detail: 'Clone proven zero-UI compliance rail once CRA-Switch hits targets.',
      },
    ];

    const base = (data.appBaseUrl || 'https://craswitch.dev').replace(/\/+$/, '');
    const craLinks = [
      { label: 'Advisory Feed', href: `${base}/feed` },
      { label: 'Lockfile Scanner', href: `${base}/tools/scanner` },
      { label: 'ENISA SRP Builder', href: `${base}/tools/enisa-srp-builder` },
      { label: 'CRA Scope Check', href: `${base}/tools/cra-scope-check` },
      { label: 'cra.yaml Builder', href: `${base}/tools/cra-yaml-builder` },
      { label: 'Remote MCP Docs', href: `${base}/docs/mcp` },
      { label: 'CLI & API Docs', href: `${base}/docs/api` },
      { label: 'Glama MCP Listing', href: 'https://glama.ai/mcp/connectors/dev.craswitch/mcp-server' },
      { label: 'Live /api/health', href: `${base}/api/health` },
      { label: 'Polar Dashboard', href: 'https://polar.sh/dashboard/the-peripety-company-llc' },
      { label: 'GitHub App Settings', href: 'https://github.com/settings/apps/cra-switch/advanced' },
      { label: 'Cloudflare Workers', href: 'https://dash.cloudflare.com' },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          'Founder Execution Checklist',
          'Persisted live in CRA Switch Cloudflare D1 (admin_checklist)',
          checklist,
          (id, done) =>
            apiFetch('/api/apps/cra-switch/checklist/toggle', {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          'Growth & Governance Milestones',
          'Auto-computed from live EU D1 installations, billing & MCP telemetry',
          pill('EU D1 + R2 · MCP LIVE', 'emerald'),
          craMilestones,
          craLinks,
        ),
      ]),
    );

    // Exploit Feed Sync Health & Daily Synthetic Canary
    const canary = data.latestCanary;
    const canarySteps = (canary && Array.isArray(canary.steps) ? canary.steps : []).map((s) => [
      el('span', { className: 'mono', text: s.name }),
      pill(s.ok ? 'PASS' : 'FAIL', s.ok ? 'emerald' : 'crimson'),
      el('span', { className: 'mono', text: `${s.durationMs || 0}ms` }),
      el('span', { className: 'subtle wrap-anywhere', text: s.detail || '—' }),
    ]);

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Exploit Feed Sync Health',
          '15-minute cron: CISA KEV + ENISA EUVD + OSV/GHSA',
          pill(`${feeds.length} feeds`, 'cyan'),
          buildTable(
            ['Feed', 'Status', 'Items', 'Last Fetch', 'Checksum / Detail'],
            feeds.map((f) => [
              el('strong', { className: 'mono', text: f.source }),
              pill(f.ok ? 'OK' : 'ERROR', f.ok ? 'emerald' : 'crimson'),
              el('span', { className: 'mono', text: f.itemCount ?? 0 }),
              el('span', { className: 'mono subtle', text: shortTime(f.fetchedAt) }),
              el('span', { className: 'mono subtle wrap-anywhere', text: f.error || String(f.checksumSha256 || '').slice(0, 12) }),
            ]),
            'No exploit feeds synced yet.',
          ),
        ),
        buildSectionPanel(
          'Daily Synthetic Canary',
          canary ? `Run ${canary.runId} · Finished ${shortTime(canary.finishedAt)}` : '6-step E2E pipeline verification',
          canary ? pill(canary.ok ? 'PASS' : 'FAIL', canary.ok ? 'emerald' : 'crimson', true) : pill('NONE', 'amber'),
          buildTable(
            ['Step', 'Status', 'Duration', 'Detail'],
            canarySteps,
            'No synthetic canary run recorded yet. Click Run Canary Now.',
          ),
        ),
      ]),
    );

    // Recent Installations & Recent Billing Events
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Recent Installations',
          'GitHub, GitLab & OCI accounts connected to CRA-Switch',
          pill(`${installations.length} shown`),
          buildTable(
            ['Account', 'Forge', 'Plan', 'Billing', 'Repos', 'Alerts'],
            installations.map((i) => [
              el('div', { className: 'row-actions' }, [
                el('strong', { className: 'mono', text: i.accountLogin }),
                i.active === false ? pill('inactive', 'crimson') : null,
              ]),
              el('span', { className: 'mono', text: i.forge }),
              pill(i.plan || 'free_oss', i.plan === 'org_399' ? 'amber' : i.plan === 'scale_149' ? 'cyan' : i.plan === 'team_49' ? 'emerald' : ''),
              el('span', { className: 'mono subtle', text: i.billingProvider }),
              el('span', { className: 'mono', text: `${i.repoCount} (${i.privateRepoCount} priv)` }),
              Number(i.openAlertCount || 0) > 0 ? pill(i.openAlertCount, 'crimson') : el('span', { className: 'subtle', text: '0' }),
            ]),
            'No installations recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Recent Billing Events',
          'Polar.sh MoR (Monthly & Annual) & GitHub Marketplace ledger',
          pill(`${billingEvents.length} shown`),
          buildTable(
            ['Provider', 'Event', 'Plan', 'Amount', 'Received'],
            billingEvents.map((ev) => [
              el('span', { className: 'mono', text: ev.provider }),
              el('span', { className: 'mono wrap-anywhere', text: ev.accountLogin ? `${ev.eventType} (${ev.accountLogin})` : ev.eventType }),
              pill(ev.plan || '—'),
              el('span', { className: 'mono', text: formatCents(ev.amountCents, ev.currency) }),
              el('span', { className: 'mono subtle', text: shortTime(ev.receivedAt) }),
            ]),
            'No billing events received yet.',
          ),
        ),
      ]),
    );

    // Loop A — Supply-Chain Advisory Drafts (explicit action guide, category filters, in-place clear/re-categorize)
    const loopAHeaderPill = pill(`${loopAPending} pending`, loopAPending > 0 ? 'amber' : 'emerald');
    const loopAStatusBar = el('div', { className: 'section-status-bar hidden', role: 'status' });
    const loopAFilterBar = el('div', { className: 'queue-filter-bar', role: 'tablist', 'aria-label': 'Filter Loop A advisory drafts' });
    const loopAListContainer = el('div');

    if (!state.queueFilters.loopA) {
      state.queueFilters.loopA = loopAPending > 0 ? 'pending' : 'all';
    }

    const loopATabs = [
      { key: 'pending', label: 'Pending Review', match: (d) => d.status === 'pending' },
      { key: 'approved', label: 'Approved', match: (d) => d.status === 'approved' },
      { key: 'published', label: 'Published', match: (d) => d.status === 'published' },
      { key: 'discarded', label: 'Discarded', match: (d) => d.status === 'discarded' },
      { key: 'all', label: 'All', match: () => true },
    ];

    const loopATipMap = {
      approved: 'Marks this draft founder-approved and moves it to Approved. Does NOT auto-post externally — copy & post manually.',
      published: 'Records this draft as published and clears it into Published history.',
      discarded: 'Clears this draft out of active review into Discarded history.',
    };

    const loopAActionMessage = {
      approved: 'moved to Approved (no auto-posting — copy & post manually).',
      published: 'cleared into Published history.',
      discarded: 'cleared into Discarded history.',
    };

    function renderLoopAContents() {
      const pendingNow = advisoryDrafts.filter((d) => d.status === 'pending').length;
      loopAHeaderPill.textContent = `${pendingNow} pending`;
      loopAHeaderPill.className = `pill ${pendingNow > 0 ? 'pill-amber' : 'pill-emerald'}`;
      syncCraDistributionKpis();

      clearEl(loopAFilterBar);
      for (const tabDef of loopATabs) {
        const count = advisoryDrafts.filter(tabDef.match).length;
        const isActive = state.queueFilters.loopA === tabDef.key;
        loopAFilterBar.appendChild(
          el(
            'button',
            {
              type: 'button',
              role: 'tab',
              'aria-selected': String(isActive),
              className: `queue-tab${isActive ? ' active' : ''}`,
              onClick: () => {
                state.queueFilters.loopA = tabDef.key;
                renderLoopAContents();
              },
            },
            [el('span', { text: tabDef.label }), el('span', { className: 'queue-tab-count', text: String(count) })],
          ),
        );
      }

      clearEl(loopAListContainer);
      const activeDef = loopATabs.find((t) => t.key === state.queueFilters.loopA) || loopATabs[0];
      const visible = advisoryDrafts.filter(activeDef.match);

      if (advisoryDrafts.length === 0) {
        loopAListContainer.appendChild(
          el('p', {
            className: 'subtle',
            text: 'No Loop A advisory drafts in queue. New qualifying supply-chain CVEs appear automatically from the 15-minute cron.',
          }),
        );
        return;
      }

      if (visible.length === 0) {
        loopAListContainer.appendChild(
          el('p', {
            className: 'subtle',
            text:
              activeDef.key === 'pending'
                ? 'All caught up — 0 advisory drafts pending review. Switch tabs above to inspect Approved, Published, or Discarded drafts.'
                : `No advisory drafts in "${activeDef.label}".`,
          }),
        );
        return;
      }

      for (const d of visible) {
        const stTone = d.status === 'published' || d.status === 'approved' ? 'emerald' : d.status === 'discarded' ? 'crimson' : 'amber';
        const stPill = pill(d.status, stTone);
        const actionButtons = [];

        const makeActionBtn = (label, nextStatus, cls) => {
          const btn = applyTip(el('button', {
            type: 'button',
            className: `btn btn-sm ${cls}`,
            text: label,
            onClick: async () => {
              const prevText = btn.textContent;
              actionButtons.forEach((b) => { b.disabled = true; });
              btn.textContent = 'Saving...';
              try {
                await apiFetch('/api/apps/cra-switch/gtm/advisory/review', {
                  method: 'POST',
                  body: JSON.stringify({ id: d.id, status: nextStatus }),
                });
                d.status = nextStatus;
                const msg = `${d.cveId} marked ${nextStatus} — ${loopAActionMessage[nextStatus] || 'updated.'}`;
                renderLoopAContents();
                setSectionStatus(loopAStatusBar, msg, false);
                showToast(msg, false);
              } catch (err) {
                const errMsg = `Advisory review failed for ${d.cveId}: ${err.message}`;
                setSectionStatus(loopAStatusBar, errMsg, true);
                showToast(errMsg, true);
                btn.textContent = prevText;
                actionButtons.forEach((b) => { b.disabled = false; });
              }
            },
          }), loopATipMap[nextStatus] || '', label);
          actionButtons.push(btn);
          return btn;
        };

        const decisionNodes = [];
        if (d.status === 'pending') {
          decisionNodes.push(
            makeActionBtn('Approve', 'approved', 'btn-primary'),
            makeActionBtn('Mark Published', 'published', 'btn-cyan'),
            makeActionBtn('Discard', 'discarded', 'btn-danger'),
          );
        } else if (d.status === 'approved') {
          decisionNodes.push(
            makeActionBtn('Mark Published', 'published', 'btn-cyan'),
            makeActionBtn('Discard', 'discarded', 'btn-danger'),
          );
        } else if (d.status === 'discarded') {
          decisionNodes.push(makeActionBtn('Restore to Approved', 'approved', 'btn-primary'));
        } else {
          decisionNodes.push(pill('Published · Archived', 'emerald'));
        }

        const copyShortBtn = el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: 'Copy Short',
          onClick: () => copyWithFeedback(d.draftShortPost, copyShortBtn),
        });
        const copyLiBtn = el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: 'Copy LinkedIn',
          onClick: () => copyWithFeedback(d.draftLinkedinPost, copyLiBtn),
        });

        loopAListContainer.appendChild(
          el('article', { className: 'card', style: { marginBottom: '0.8rem', background: 'var(--bg-inset)' } }, [
            el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' } }, [
              el('div', null, [
                el('div', { className: 'row-actions' }, [
                  el('strong', { className: 'mono', text: d.cveId }),
                  pill(d.classification === 'ACTIVE_EXPLOITATION' ? 'ACTIVE EXPLOITATION' : 'WATCHLIST ONLY', d.classification === 'ACTIVE_EXPLOITATION' ? 'crimson' : ''),
                  pill(d.ecosystem, 'cyan'),
                  stPill,
                ]),
                el('div', { className: 'subtle mono', style: { marginTop: '0.28rem' }, text: `Package: ${d.packageName} (${d.affectedRange}) · Feed: ${d.sourceFeed}${typeof d.epssScore === 'number' ? ` · EPSS ${(d.epssScore * 100).toFixed(1)}%` : ''}` }),
                d.advisoryUrl ? el('div', { style: { marginTop: '0.2rem' } }, [extLink(`${d.advisoryUrl} ↗`, d.advisoryUrl, 'mono')]) : null,
              ]),
              el('div', { className: 'row-actions' }, decisionNodes),
            ]),
            el('div', { className: 'grid-2', style: { marginTop: '0.75rem' } }, [
              el('div', { className: 'draft-box' }, [
                el('div', { className: 'draft-box-head' }, [el('span', { className: 'kpi-label', text: 'Short Post' }), copyShortBtn]),
                el('pre', { className: 'draft-pre mono wrap-anywhere', text: d.draftShortPost || '' }),
              ]),
              el('div', { className: 'draft-box' }, [
                el('div', { className: 'draft-box-head' }, [el('span', { className: 'kpi-label', text: 'LinkedIn / Long-Form' }), copyLiBtn]),
                el('pre', { className: 'draft-pre mono wrap-anywhere', text: d.draftLinkedinPost || '' }),
              ]),
            ]),
          ]),
        );
      }
    }

    if (SHOW_LOOP_A_SOCIAL) {
      renderLoopAContents();

      viewport.appendChild(
        buildSectionPanel(
          'Loop A — Supply-Chain Advisory Drafts (gtm_advisory_drafts)',
          'Deterministic classification · Manual social publishing only',
          loopAHeaderPill,
          [
            buildApprovalGuide([
              { label: 'Approve', detail: 'Marks draft founder-approved and moves it to Approved. Does NOT auto-post to X, Bluesky, or LinkedIn — copy & post manually.' },
              { label: 'Mark Published', detail: 'Records the draft as posted and clears it into Published history.' },
              { label: 'Discard', detail: 'Removes the draft from active review into Discarded history.' },
            ]),
            loopAFilterBar,
            loopAStatusBar,
            loopAListContainer,
          ],
        ),
      );
    }

    // Loop B — US & UK Corporate Prospect Queue (explicit action guide, category filters, in-place clear/re-categorize)
    const loopBHeaderSupPill = pill(`Suppressed: ${data.gtmSuppressionCount || 0}`, 'crimson');
    const loopBExportBtn = applyTip(el('button', {
      type: 'button',
      className: 'btn btn-cyan btn-sm',
      text: `Export Approved CSV (${prospects.filter((p) => p.status === 'approved').length})`,
      onClick: () => downloadCsv('/api/apps/cra-switch/gtm/prospects/export', 'cra-switch-approved-prospects.csv'),
    }), 'Downloads an OWASP formula-safe CSV containing ONLY Approved, unsuppressed US corporate & UK Ltd/PLC leads (re-checked against Section 0 guardrails on export).', 'Export Approved CSV');
    const loopBStatusBar = el('div', { className: 'section-status-bar hidden', role: 'status' });
    const loopBFilterBar = el('div', { className: 'queue-filter-bar', role: 'tablist', 'aria-label': 'Filter Loop B corporate prospects' });
    const loopBTableContainer = el('div');

    if (!state.queueFilters.loopB) {
      state.queueFilters.loopB = loopBQueued > 0 ? 'queued_review' : 'all';
    }

    const loopBTabs = [
      { key: 'queued_review', label: 'Pending Review', match: (p) => p.status === 'queued_review' },
      { key: 'approved', label: 'Approved · Ready for CSV', match: (p) => p.status === 'approved' },
      { key: 'rejected', label: 'Rejected', match: (p) => p.status === 'rejected' },
      { key: 'suppressed', label: 'Suppressed', match: (p) => p.status === 'suppressed' },
      { key: 'all', label: 'All', match: () => true },
    ];

    const loopBTipMap = {
      approved: 'Moves this prospect into Approved · Ready for CSV and includes them in Export Approved CSV. Does NOT send any email automatically.',
      rejected: 'Clears this prospect from review into Rejected (excluded from CSV export; reversible).',
      suppressed: 'Permanent opt-out — adds email and domain to gtm_suppressions and blocks all future discovery runs & CSV exports.',
    };

    const loopBActionMessage = {
      approved: 'moved to Approved · Ready for CSV (no email sent automatically).',
      rejected: 'cleared into Rejected (excluded from CSV export).',
      suppressed: 'permanently added to gtm_suppressions and moved to Suppressed.',
    };

    function renderLoopBContents() {
      const approvedNow = prospects.filter((p) => p.status === 'approved').length;
      loopBHeaderSupPill.textContent = `Suppressed: ${data.gtmSuppressionCount || 0}`;
      loopBExportBtn.textContent = `Export Approved CSV (${approvedNow})`;
      syncCraDistributionKpis();

      clearEl(loopBFilterBar);
      for (const tabDef of loopBTabs) {
        const count = prospects.filter(tabDef.match).length;
        const isActive = state.queueFilters.loopB === tabDef.key;
        loopBFilterBar.appendChild(
          el(
            'button',
            {
              type: 'button',
              role: 'tab',
              'aria-selected': String(isActive),
              className: `queue-tab${isActive ? ' active' : ''}`,
              onClick: () => {
                state.queueFilters.loopB = tabDef.key;
                renderLoopBContents();
              },
            },
            [el('span', { text: tabDef.label }), el('span', { className: 'queue-tab-count', text: String(count) })],
          ),
        );
      }

      clearEl(loopBTableContainer);
      const activeDef = loopBTabs.find((t) => t.key === state.queueFilters.loopB) || loopBTabs[0];
      const visible = prospects.filter(activeDef.match);

      const prospectRows = visible.map((p) => {
        const stTone =
          p.status === 'approved' || p.status === 'replied'
            ? 'emerald'
            : p.status === 'sent'
              ? 'cyan'
              : p.status === 'suppressed' || p.status === 'rejected'
                ? 'crimson'
                : 'amber';
        const stPill = pill(p.status, stTone);
        const rowBtns = [];

        const reviewBtn = (label, nextStatus, cls) => {
          const btn = applyTip(el('button', {
            type: 'button',
            className: `btn btn-sm ${cls}`,
            text: label,
            onClick: async () => {
              const prevText = btn.textContent;
              rowBtns.forEach((b) => { b.disabled = true; });
              btn.textContent = 'Saving...';
              try {
                const prevStatus = p.status;
                await apiFetch('/api/apps/cra-switch/gtm/prospect/review', {
                  method: 'POST',
                  body: JSON.stringify({ id: p.id, status: nextStatus }),
                });
                p.status = nextStatus;
                if (nextStatus === 'suppressed' && prevStatus !== 'suppressed') {
                  data.gtmSuppressionCount = Number(data.gtmSuppressionCount || 0) + 1;
                }
                const msg = `${p.companyName} marked ${nextStatus} — ${loopBActionMessage[nextStatus] || 'updated.'}`;
                renderLoopBContents();
                setSectionStatus(loopBStatusBar, msg, false);
                showToast(msg, false);
              } catch (err) {
                const errMsg = `Prospect review failed for ${p.companyName}: ${err.message}`;
                setSectionStatus(loopBStatusBar, errMsg, true);
                showToast(errMsg, true);
                btn.textContent = prevText;
                rowBtns.forEach((b) => { b.disabled = false; });
              }
            },
          }), loopBTipMap[nextStatus] || '', label);
          rowBtns.push(btn);
          return btn;
        };

        const decisionNodes = [];
        if (p.status === 'queued_review') {
          decisionNodes.push(
            reviewBtn('Approve', 'approved', 'btn-primary'),
            reviewBtn('Reject', 'rejected', ''),
            reviewBtn('Suppress', 'suppressed', 'btn-danger'),
          );
        } else if (p.status === 'approved') {
          decisionNodes.push(
            reviewBtn('Reject', 'rejected', ''),
            reviewBtn('Suppress', 'suppressed', 'btn-danger'),
          );
        } else if (p.status === 'rejected') {
          decisionNodes.push(
            reviewBtn('Approve', 'approved', 'btn-primary'),
            reviewBtn('Suppress', 'suppressed', 'btn-danger'),
          );
        } else if (p.status === 'suppressed') {
          decisionNodes.push(pill('Permanently Suppressed', 'crimson'));
        } else {
          decisionNodes.push(reviewBtn('Suppress', 'suppressed', 'btn-danger'));
        }

        return [
          el('div', { className: 'wrap-anywhere' }, [el('strong', { text: p.companyName }), el('div', { className: 'mono subtle', text: p.companyDomain })]),
          pill(p.legalEntityType ? `${p.countryCode} · ${p.legalEntityType}` : p.countryCode, 'cyan'),
          el('div', { className: 'mono wrap-anywhere' }, [
            el('div', { text: p.publicRepo }),
            el('div', { className: 'row-actions', style: { marginTop: '0.2rem', fontSize: '0.74rem' } }, [
              p.euSignalUrl ? extLink('EU Signal ↗', p.euSignalUrl) : null,
              p.contactSourceUrl ? extLink('Source ↗', p.contactSourceUrl) : null,
            ]),
          ]),
          el('div', { className: 'wrap-anywhere' }, [
            el('div', { text: p.contactName || p.contactRole }),
            p.contactName && p.contactRole ? el('div', { className: 'subtle', text: p.contactRole }) : null,
            el('div', { className: 'mono subtle', text: p.contactEmailLower }),
          ]),
          p.previewUrl
            ? el('div', { className: 'mono' }, [
                extLink('7d Preview ↗', p.previewUrl, 'mono'),
                p.previewExpiresAt ? el('div', { className: 'subtle', style: { fontSize: '0.72rem' }, text: `Exp: ${String(p.previewExpiresAt).slice(0, 10)}` }) : null,
              ])
            : el('span', { className: 'subtle', text: '—' }),
          stPill,
          el('div', { className: 'row-actions' }, decisionNodes),
        ];
      });

      const emptyMsg =
        prospects.length === 0
          ? 'No US/UK corporate prospects queued yet.'
          : activeDef.key === 'queued_review'
            ? 'All caught up — 0 prospects pending review. Switch tabs above to view Approved (Ready for CSV), Rejected, or Suppressed leads.'
            : `No prospects in "${activeDef.label}".`;

      loopBTableContainer.appendChild(
        buildTable(
          ['Company', 'Jurisdiction', 'Repo & Proof', 'Contact', '7-Day Preview', 'Status', 'Decision'],
          prospectRows,
          emptyMsg,
        ),
      );
    }

    renderLoopBContents();

    viewport.appendChild(
      buildSectionPanel(
        'Loop B — US & UK Corporate Prospect Queue (gtm_prospects)',
        'Strictly US & UK (Ltd/PLC) corporate leads only · Verified EU commercial signal & suppression audit',
        el('div', { className: 'row-actions' }, [loopBHeaderSupPill, loopBExportBtn]),
        [
          buildApprovalGuide([
            { label: 'Approve', detail: 'Moves lead to Approved · Ready for CSV and includes it in Export Approved CSV. Does NOT send any email automatically.' },
            { label: 'Reject', detail: 'Clears lead from review into Rejected (excluded from CSV export; can be approved later).' },
            { label: 'Suppress', detail: 'Permanent opt-out — adds email + domain to gtm_suppressions and blocks all future discovery runs & exports.' },
          ]),
          loopBFilterBar,
          loopBStatusBar,
          loopBTableContainer,
        ],
      ),
    );

    // MCP Specifier Channel — Kill-Switch Telemetry (Day 30 / 60 / 90)
    const mcpFreeCallers = Number(mcpAttr.uniqueFreeCallers30d || 0);
    const mcpOAuthLinks = Number(mcpAttr.oauthLinkings60d || 0);
    const mcpPaidConv = Number(mcpAttr.paidConversions90d || 0);
    const mcpFreePct = Math.min(100, Math.round((mcpFreeCallers / 100) * 100));
    const mcpOAuthPct = Math.min(100, Math.round((mcpOAuthLinks / 5) * 100));
    const mcpConvPct = Math.min(100, Math.round((mcpPaidConv / 2) * 100));
    const mcpByToolEntries = Object.entries(mcpAttr.byTool || {}).sort((a, b) => Number(b[1]) - Number(a[1]));

    viewport.appendChild(
      buildSectionPanel(
        'MCP Specifier Channel — Kill-Switch Telemetry',
        'Remote Streamable HTTP MCP (mcp.craswitch.dev/mcp) funnel vs Day-30 (>=100 callers), Day-60 (>=5 OAuth), Day-90 (>=2 paid) gates',
        el('div', { className: 'row-actions' }, [
          pill(`30d: ${mcpFreeCallers}/100`, mcpFreeCallers >= 100 ? 'emerald' : 'cyan'),
          pill(`60d: ${mcpOAuthLinks}/5`, mcpOAuthLinks >= 5 ? 'emerald' : 'amber'),
          pill(`90d: ${mcpPaidConv}/2`, mcpPaidConv >= 2 ? 'emerald' : ''),
        ]),
        [
          el('div', { className: 'grid-4', style: { marginBottom: '0.85rem' } }, [
            buildKpiCard(
              'Unique Free MCP Callers (30d)',
              `${mcpFreeCallers} / 100`,
              mcpFreeCallers >= 100 ? 'kpi-emerald' : 'kpi-cyan',
              `${mcpFreePct}% of Day-30 gate · ${mcpAttr.totalFreeCalls || 0} total calls`,
              buildProgressTrack(mcpFreePct),
            ),
            buildKpiCard(
              'MCP OAuth Linkings (60d)',
              `${mcpOAuthLinks} / 5`,
              mcpOAuthLinks >= 5 ? 'kpi-emerald' : 'kpi-amber',
              `${mcpOAuthPct}% of Day-60 gate · ${mcpAttr.paidToolCalls || 0} Tier B calls`,
              buildProgressTrack(mcpOAuthPct),
            ),
            buildKpiCard(
              'MCP Paid Conversions (90d)',
              `${mcpPaidConv} / 2`,
              mcpPaidConv >= 2 ? 'kpi-emerald' : '',
              `${mcpConvPct}% of Day-90 gate · ${mcpAttr.mcpCheckoutClicks || 0} ?ref=mcp clicks`,
              buildProgressTrack(mcpConvPct),
            ),
            buildKpiCard(
              'Remote MCP Endpoints',
              'LIVE',
              'kpi-emerald',
              'mcp.craswitch.dev/mcp · Official Registry 2.1.0 + Glama',
            ),
          ]),
          el('div', { className: 'row-actions' }, [
            el('span', { className: 'kpi-label', text: 'Calls by Tool:' }),
            ...(mcpByToolEntries.length > 0
              ? mcpByToolEntries.map(([tool, count]) => pill(`${tool}: ${count}`, 'cyan'))
              : [el('span', { className: 'subtle mono', text: 'No MCP tool calls recorded yet.' })]),
          ]),
        ],
      ),
    );

    // Phase 2 CRA-File Waitlist
    const wlTotal = Number(waitlist.totalSignups || 0);
    const wlGatePct = Math.min(100, Math.round((wlTotal / 15) * 100));
    const wlLeads = waitlist.recentLeads || [];
    const wlByTier = waitlist.byTier || {};
    const wlByProduct = waitlist.byProductType || {};
    const tierDefs = [
      ['starter_149', '$149 Starter', 'cyan'],
      ['growth_399', '$399 Growth', 'emerald'],
      ['scale_899', '$899 Scale', 'amber'],
      ['unsure', 'Unsure', ''],
    ];
    const prodDefs = [
      ['sdk_library', 'SDK / Library'],
      ['container_selfhosted', 'Container / Self-Hosted'],
      ['desktop_mobile', 'Desktop / Mobile'],
      ['iot_embedded', 'IoT / Embedded'],
      ['commercial_oss', 'Commercial OSS'],
      ['other', 'Other'],
    ];
    viewport.appendChild(
      buildSectionPanel(
        'Phase 2 Demand — CRA-File Early Access',
        'Painted-door demand validation for Dec 2027 Annex VII Technical File compiler (Day-60 Go/No-Go gate: 15 signups)',
        el('div', { className: 'row-actions' }, [
          pill(wlTotal >= 15 ? 'GO THRESHOLD MET' : `${wlTotal} / 15 GATE`, wlTotal >= 15 ? 'emerald' : 'cyan'),
          applyTip(el('button', {
            type: 'button',
            className: 'btn btn-cyan btn-sm',
            text: 'Export Waitlist CSV',
            onClick: () => downloadCsv('/api/apps/cra-switch/cra-file-waitlist.csv', 'cra-file-waitlist.csv'),
          }), 'Downloads an OWASP formula-safe CSV of all Phase 2 CRA-File early-access signups (tier, product type, EU product count, founder prepay flag, and source page).', 'Export Waitlist CSV'),
        ]),
        [
          el('div', { className: 'grid-4', style: { marginBottom: '0.9rem' } }, [
            buildKpiCard('Early-Access Signups', `${wlTotal} / 15`, wlTotal >= 15 ? 'kpi-emerald' : 'kpi-cyan', `${wlGatePct}% of Day-60 gate`, buildProgressTrack(wlGatePct)),
            buildKpiCard('Founder-Prepay (-30%)', waitlist.founderPrepayCount || 0, 'kpi-emerald', 'Annual prepay interest'),
            buildKpiCard('cra.yaml Downloads', waitlist.craYamlDownloadCount || 0, '', 'From /tools/cra-yaml-builder'),
            buildKpiCard('Tool -> Waitlist Conv.', `${waitlist.conversionRatePct || 0}%`, 'kpi-amber', 'Signups vs downloads'),
          ]),
          el('div', { style: { display: 'grid', gap: '0.5rem', marginBottom: '0.9rem' } }, [
            el('div', { className: 'row-actions' }, [
              el('span', { className: 'kpi-label', text: 'By Tier:' }),
              ...tierDefs.map(([key, label, tone]) => pill(`${label}: ${wlByTier[key] || 0}`, tone)),
            ]),
            el('div', { className: 'row-actions' }, [
              el('span', { className: 'kpi-label', text: 'By Product Type:' }),
              ...prodDefs.map(([key, label]) => pill(`${label}: ${wlByProduct[key] || 0}`)),
            ]),
          ]),
          buildTable(
            ['Email', 'GitHub Org', 'Product Type', 'Products', 'Tier', 'Prepay', 'Source', 'Created'],
            wlLeads.map((l) => [
              el('strong', { className: 'mono wrap-anywhere', text: l.email }),
              el('span', { className: 'mono subtle', text: l.githubOrg || '—' }),
              el('span', { className: 'mono', text: l.productType }),
              el('span', { className: 'mono', text: l.productCount }),
              pill(l.selectedTier, 'cyan'),
              l.willingToPrepay ? pill('Yes (-30%)', 'emerald') : el('span', { className: 'subtle', text: 'No' }),
              el('span', { className: 'mono subtle', text: l.sourcePage }),
              el('span', { className: 'mono subtle', text: shortTime(l.createdAt) }),
            ]),
            'No CRA-File early-access signups yet.',
          ),
        ],
      ),
    );

    // Mint 7-Day Clean Buyer-Proof Preview
    const pvOrg = el('input', { className: 'input', type: 'text', required: true, placeholder: 'acme-us' });
    const pvRepo = el('input', { className: 'input', type: 'text', required: true, placeholder: 'payments-sdk' });
    const pvCount = el('input', { className: 'input', type: 'number', min: 0, value: 0 });
    const pvTtl = el('input', { className: 'input', type: 'number', min: 1, max: 7, value: 7, required: true });
    const pvNote = el('input', { className: 'input', type: 'text', placeholder: 'Informational EU CRA OpenVEX buyer-proof preview (clean only).' });
    const pvResult = el('div', { className: 'ops-banner ops-banner-minted hidden mono wrap-anywhere' });
    const pvBtn = applyTip(
      el('button', { type: 'submit', className: 'btn btn-primary', text: 'Mint 7-Day Clean Preview' }),
      'Mints a clean, non-indexable (noindex, nofollow) OpenVEX buyer-proof preview URL stored in D1 with a strict 1–7 day TTL.',
      'Mint 7-Day Preview',
    );

    const previewForm = el(
      'form',
      {
        style: { display: 'grid', gap: '0.75rem' },
        onSubmit: async (ev) => {
          ev.preventDefault();
          pvBtn.disabled = true;
          pvBtn.textContent = 'Minting...';
          try {
            const res = await apiFetch('/api/apps/cra-switch/preview/create', {
              method: 'POST',
              body: JSON.stringify({
                orgSlug: pvOrg.value.trim(),
                repoSlug: pvRepo.value.trim(),
                componentCount: Number(pvCount.value) || 0,
                ttlDays: Number(pvTtl.value) || 7,
                payload: { status: 'clean', componentCount: Number(pvCount.value) || 0, note: pvNote.value.trim() || undefined },
              }),
            });
            clearEl(pvResult);
            const copyUrlBtn = el('button', {
              type: 'button',
              className: 'btn btn-cyan btn-sm',
              text: 'Copy URL',
              onClick: () => copyWithFeedback(res.previewUrl, copyUrlBtn),
            });
            pvResult.appendChild(
              el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' } }, [
                el('div', null, [
                  el('div', { className: 'kpi-label', text: 'Minted Clean 7-Day Preview URL' }),
                  extLink(res.previewUrl, res.previewUrl, 'mono'),
                ]),
                copyUrlBtn,
              ]),
            );
            pvResult.className = 'ops-banner ops-banner-minted mono wrap-anywhere';
            data.activePreviewCount = Number(data.activePreviewCount || 0) + 1;
            syncCraDistributionKpis();
            showToast(`Minted 7-day clean preview for ${pvOrg.value.trim()}/${pvRepo.value.trim()}.`, false);
          } catch (err) {
            pvResult.textContent = `Preview mint failed: ${err.message}`;
            pvResult.className = 'ops-banner ops-banner-err';
            showToast(`Preview mint failed: ${err.message}`, true);
          } finally {
            pvBtn.disabled = false;
            pvBtn.textContent = 'Mint 7-Day Clean Preview';
          }
        },
      },
      [
        el('div', { className: 'grid-4' }, [
          el('div', null, [el('label', { className: 'field-label', text: 'Org Slug' }), pvOrg]),
          el('div', null, [el('label', { className: 'field-label', text: 'Repo Slug' }), pvRepo]),
          el('div', null, [el('label', { className: 'field-label', text: 'Component Count' }), pvCount]),
          el('div', null, [el('label', { className: 'field-label', text: 'TTL Days (1-7)' }), pvTtl]),
        ]),
        el('div', { className: 'form-inline' }, [
          el('div', { className: 'field-grow' }, [el('label', { className: 'field-label', text: 'Optional Note' }), pvNote]),
          pvBtn,
        ]),
        pvResult,
      ],
    );

    viewport.appendChild(
      buildSectionPanel(
        'Mint 7-Day Clean Buyer-Proof Preview',
        'Section 0 Clean-Only Guardrail · Non-indexable informational OpenVEX buyer-proof link',
        pill('Clean-Only Guardrail', 'emerald'),
        previewForm,
      ),
    );

    // Legacy HITL Queue (hidden alongside Loop A while SHOW_LOOP_A_SOCIAL is false)
    if (SHOW_LOOP_A_SOCIAL && hitlQueue.length > 0) {
      const hitlPendingInit = hitlQueue.filter((x) => x.status === 'pending').length;
      const hitlHeaderPill = pill(`${hitlPendingInit} pending`, hitlPendingInit > 0 ? 'amber' : 'emerald');
      const hitlStatusBar = el('div', { className: 'section-status-bar hidden', role: 'status' });
      const hitlFilterBar = el('div', { className: 'queue-filter-bar', role: 'tablist', 'aria-label': 'Filter HITL drafts' });
      const hitlTableContainer = el('div');

      if (!state.queueFilters.hitl) {
        state.queueFilters.hitl = hitlPendingInit > 0 ? 'pending' : 'all';
      }

      const hitlTabs = [
        { key: 'pending', label: 'Pending', match: (x) => x.status === 'pending' },
        { key: 'approved', label: 'Approved', match: (x) => x.status === 'approved' },
        { key: 'rejected', label: 'Rejected', match: (x) => x.status === 'rejected' },
        { key: 'all', label: 'All', match: () => true },
      ];

      function renderHitlContents() {
        const pendingNow = hitlQueue.filter((x) => x.status === 'pending').length;
        hitlHeaderPill.textContent = `${pendingNow} pending`;
        hitlHeaderPill.className = `pill ${pendingNow > 0 ? 'pill-amber' : 'pill-emerald'}`;

        clearEl(hitlFilterBar);
        for (const tabDef of hitlTabs) {
          const count = hitlQueue.filter(tabDef.match).length;
          const isActive = state.queueFilters.hitl === tabDef.key;
          hitlFilterBar.appendChild(
            el(
              'button',
              {
                type: 'button',
                role: 'tab',
                'aria-selected': String(isActive),
                className: `queue-tab${isActive ? ' active' : ''}`,
                onClick: () => {
                  state.queueFilters.hitl = tabDef.key;
                  renderHitlContents();
                },
              },
              [el('span', { text: tabDef.label }), el('span', { className: 'queue-tab-count', text: String(count) })],
            ),
          );
        }

        clearEl(hitlTableContainer);
        const activeDef = hitlTabs.find((t) => t.key === state.queueFilters.hitl) || hitlTabs[0];
        const visible = hitlQueue.filter(activeDef.match);

        hitlTableContainer.appendChild(
          buildTable(
            ['Channel', 'Applicability', 'Draft Content', 'Status', 'Created', 'Decision'],
            visible.map((item) => {
              const st = pill(item.status, item.status === 'approved' ? 'emerald' : item.status === 'rejected' ? 'crimson' : 'amber');
              const appNode =
                item.applicability === 'active_exploitation_art14'
                  ? pill('ART. 14 TRIGGER', 'crimson')
                  : item.applicability === 'watchlist_only'
                    ? pill('WATCHLIST ONLY', 'amber')
                    : el('span', { className: 'subtle', text: '—' });
              const rowBtns = [];
              const makeHitlBtn = (label, nextStatus, cls) => {
                const b = applyTip(el('button', {
                  type: 'button',
                  className: `btn btn-sm ${cls}`,
                  text: label,
                  onClick: async () => {
                    const prevText = b.textContent;
                    rowBtns.forEach((btn) => { btn.disabled = true; });
                    b.textContent = 'Saving...';
                    try {
                      await apiFetch('/api/apps/cra-switch/hitl/review', {
                        method: 'POST',
                        body: JSON.stringify({ id: item.id, status: nextStatus }),
                      });
                      item.status = nextStatus;
                      item.reviewedBy = 'founder';
                      const msg = `Draft "${item.title}" marked ${nextStatus} — moved to ${nextStatus === 'approved' ? 'Approved (no auto-posting)' : 'Rejected'}.`;
                      renderHitlContents();
                      setSectionStatus(hitlStatusBar, msg, false);
                      showToast(msg, false);
                    } catch (err) {
                      const errMsg = `HITL review failed: ${err.message}`;
                      setSectionStatus(hitlStatusBar, errMsg, true);
                      showToast(errMsg, true);
                      b.textContent = prevText;
                      rowBtns.forEach((btn) => { btn.disabled = false; });
                    }
                  },
                }), nextStatus === 'approved' ? 'Marks this draft founder-approved and moves it to Approved (zero autonomous external posting).' : 'Clears this draft from pending review into Rejected.', label);
                rowBtns.push(b);
                return b;
              };
              const act = item.status === 'pending'
                ? el('div', { className: 'row-actions' }, [
                    makeHitlBtn('Approve', 'approved', 'btn-primary'),
                    makeHitlBtn('Reject', 'rejected', 'btn-danger'),
                  ])
                : el('span', { className: 'mono subtle', text: item.reviewedBy ? `${item.status} · ${item.reviewedBy}` : item.status });
              return [
                el('div', null, [pill(item.channel, 'cyan'), item.cveId ? el('div', { className: 'mono subtle', style: { marginTop: '0.2rem' }, text: item.cveId }) : null]),
                appNode,
                el('div', { className: 'wrap-anywhere' }, [
                  el('strong', { text: item.title }),
                  el('div', { className: 'subtle', text: item.body }),
                  item.targetUrl ? el('div', { style: { marginTop: '0.2rem' } }, [extLink(item.targetUrl, item.targetUrl, 'mono')]) : null,
                ]),
                st,
                el('span', { className: 'mono subtle', text: shortTime(item.createdAt) }),
                act,
              ];
            }),
            activeDef.key === 'pending'
              ? 'All caught up — 0 legacy HITL drafts pending review.'
              : `No drafts in "${activeDef.label}".`,
          ),
        );
      }

      renderHitlContents();

      viewport.appendChild(
        buildSectionPanel(
          'HITL Social & Advisory Approval Queue',
          'Legacy v2 social queue · Zero autonomous posting without founder approval',
          hitlHeaderPill,
          [
            buildApprovalGuide([
              { label: 'Approve', detail: 'Marks draft founder-approved and clears it into Approved (does NOT auto-post externally).' },
              { label: 'Reject', detail: 'Clears draft from pending review into Rejected.' },
            ]),
            hitlFilterBar,
            hitlStatusBar,
            hitlTableContainer,
          ],
        ),
      );
    }

    // Evidence Exports & Open Article 14 KEV Alerts
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Customer-Owned Evidence Exports (10-Year WORM)',
          'Signed Ed25519 / RFC-3161 bundle exports to customer Git & AWS S3 Object Lock WORM',
          pill(`${evidenceExports.length} exports`),
          buildTable(
            ['Bundle ID', 'Target', 'Destination', 'Integrity', 'Status', 'Exported'],
            evidenceExports.map((ex) => [
              el('strong', { className: 'mono', text: ex.bundleId }),
              pill(ex.target, 'cyan'),
              el('span', { className: 'mono subtle wrap-anywhere', text: ex.destinationUri || '—' }),
              el('span', { className: 'mono subtle', text: `${String(ex.manifestSha256 || '').slice(0, 14)} · ${ex.rfc3161Timestamped ? 'RFC3161' : 'Ed25519'}` }),
              el('div', null, [
                pill(ex.status, ex.status === 'succeeded' ? 'emerald' : 'crimson'),
                ex.error ? el('div', { className: 'subtle', style: { color: 'var(--crimson-bright)' }, text: ex.error }) : null,
              ]),
              el('span', { className: 'mono subtle', text: shortTime(ex.exportedAt) }),
            ]),
            'No customer-owned evidence bundle exports recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Open Article 14 KEV Alerts',
          '4h triage SLA vs 24h vendor-confirmed statutory clock',
          pill(`${openAlerts.length} open`, confirmedCount > 0 ? 'crimson' : openAlerts.length > 0 ? 'amber' : 'emerald'),
          buildTable(
            ['Repository', 'CVE / EUVD', 'Triage / Stage', 'Deadline', 'Scope'],
            openAlerts.map((al) => {
              const confirmed = al.triageState === 'confirmed_exploited' || Boolean(al.confirmedAt);
              const repoLabel = `${al.owner}/${al.repo}`;
              const repoNode = al.isPrivate
                ? el('div', { className: 'row-actions' }, [
                    el('span', { className: 'mono', text: repoLabel }),
                    pill('priv · token required'),
                  ])
                : extLink(repoLabel, `${base}/status/${encodeURIComponent(al.owner)}/${encodeURIComponent(al.repo)}`, 'mono');
              return [
                repoNode,
                el('strong', { className: 'mono', text: [al.cveId || al.vulnId, al.euvdId].filter(Boolean).join(' · ') }),
                el('div', { className: 'row-actions' }, [
                  pill(confirmed ? 'CONFIRMED 24H' : 'TRIAGE 4H', confirmed ? 'crimson' : 'amber'),
                  pill(al.stage || 'open'),
                ]),
                el('span', { className: 'mono subtle', text: confirmed ? shortTime(al.earlyWarningDueAt) : (al.triageSlaDueAt ? `Triage SLA: ${shortTime(al.triageSlaDueAt)}` : 'Not started') }),
                el('span', { className: 'mono subtle', text: `${(al.matchedPurls || []).length} PURL(s)` }),
              ];
            }),
            'Zero open KEV alerts across monitored repositories.',
          ),
        ),
      ]),
    );

    viewport.appendChild(
      buildExplainerCinemaPanel(
        'cra-switch',
        EXPLAINER_CONFIG['cra-switch'].title,
        EXPLAINER_CONFIG['cra-switch'].tagline,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Tab 4: NHI As Code (100% Feature Parity with retired nhiascode.dev/admin)
  // -------------------------------------------------------------------------

  function renderNhiAsCodeTab(viewport, data) {
    const k = data.kpis || {};
    const checklist = data.checklist || [];
    const configChecks = data.configChecks || [];
    const orgSummaries = data.orgSummaries || [];
    const installations = data.installations || [];
    const subscriptions = data.subscriptions || [];
    const remediationPrs = data.remediationPrs || [];
    const offboardingEvents = data.offboardingEvents || [];
    const recentAudit = data.recentAudit || [];
    const adminAuditLogs = data.adminAuditLogs || [];
    const canaryRuns = data.canaryRuns || [];

    const latestCanary = canaryRuns[0] || null;
    let canarySteps = [];
    if (latestCanary && latestCanary.steps_json) {
      try {
        const parsed = JSON.parse(latestCanary.steps_json);
        if (Array.isArray(parsed)) canarySteps = parsed;
      } catch {}
    }

    const anyBroken = Number(k.brokenCheckpointsCount || 0) > 0;
    const anyVerified = Number(k.verifiedCheckpointsCount || 0) > 0;
    const chainBanner = anyBroken ? 'ALERT' : anyVerified ? 'VERIFIED' : 'PENDING';
    const missingCfg = configChecks.filter((c) => c.status === 'missing').length;
    const canaryFailed = latestCanary && latestCanary.ok !== 1;
    const mrrUsd = Number(k.mrrCents || 0) / 100;
    const arrUsd = Number(k.arrCents || 0) / 100;
    const installPct = Math.min(100, Math.round((Number(k.activeInstallations || 0) / 100) * 100));

    const statusPill =
      canaryFailed || anyBroken || missingCfg > 0
        ? pill(
            `Attention (${canaryFailed ? 'Canary Fail' : anyBroken ? 'Audit Alert' : `${missingCfg} Config Missing`})`,
            'crimson',
            true,
          )
        : !latestCanary
          ? pill('Awaiting Canary', 'amber', true)
          : pill('All Systems Nominal', 'emerald', true);

    const canaryBtn = applyTip(el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Run Canary Now',
      onClick: async () => {
        canaryBtn.disabled = true;
        canaryBtn.textContent = 'Running...';
        try {
          const res = await apiFetch('/api/apps/nhi-as-code/canary', { method: 'POST', body: '{}' });
          showToast(`NHI As Code synthetic canary ${res.ok ? 'PASSED' : 'FAILED'}.`, !res.ok);
          await loadAndRenderActiveTab(true, { preserveScroll: true });
        } catch (err) {
          showToast(`NHI canary failed: ${err.message}`, true);
        } finally {
          canaryBtn.disabled = false;
          canaryBtn.textContent = 'Run Canary Now';
        }
      },
    }), 'Runs the NHI As Code end-to-end synthetic canary verifying workflow parsing, OIDC detection, Ed25519 signing, and audit-chain integrity.', 'Run NHI Canary');

    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: 'NHI As Code · Control-Plane & Agentic CI Command' }),
            pill('v1.1.0', 'cyan'),
            pill('Agentic CI Detonation', 'amber'),
            statusPill,
          ]),
          el('div', { className: 'muted', text: `Zero-secret telemetry from ${data.appBaseUrl || 'https://nhiascode.dev'} · Fusepin runtime detonation folded in · Snapshot ${shortTime(data.generatedAt)}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          canaryBtn,
          el('button', { type: 'button', className: 'btn btn-sm', text: 'Refresh', onClick: () => loadAndRenderActiveTab(true, { preserveScroll: true }) }),
        ]),
      ]),
    );

    // Executive KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(
          'Estimated MRR',
          formatUsd(mrrUsd),
          'kpi-emerald',
          `Starter×${k.starterOrgs || 0} · Team×${k.teamOrgs || 0} · Growth×${k.growthOrgs || 0} · Scale×${k.scaleOrgs || 0} · ARR ${formatUsd(arrUsd)}`,
        ),
        buildKpiCard(
          'Orgs & GitHub Installs',
          `${k.totalOrgs || 0} orgs`,
          '',
          `${k.activeInstallations || 0} active GitHub installs · ${installPct}% to 100`,
          buildProgressTrack(installPct),
        ),
        buildKpiCard(
          'NHI Posture & Remediation',
          `${k.totalIdentities || 0} NHIs`,
          Number(k.criticalFindingsCount || 0) > 0 ? 'kpi-crimson' : Number(k.openFindingsCount || 0) > 0 ? 'kpi-amber' : 'kpi-cyan',
          `Static keys: ${k.staticKeyCount || 0} · Open: ${k.openFindingsCount || 0} (${k.criticalFindingsCount || 0} crit)`,
          el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `PRs: ${k.remediationPrsTotal || 0} (${k.remediationPrsMerged || 0} merged) · Snapshots: ${k.totalSnapshots || 0}` }),
        ),
        buildKpiCard(
          'Integrity & Canary',
          chainBanner,
          anyBroken ? 'kpi-crimson' : anyVerified ? 'kpi-emerald' : 'kpi-amber',
          `Canary: ${latestCanary ? (latestCanary.ok === 1 ? 'PASS' : 'FAIL') : 'NONE'} · Trust Portals: ${k.publicTrustOrgs || 0}`,
          el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `Audit entries: ${k.auditEntriesCount || 0} · Webhooks deduped: ${k.webhookDeliveriesCount || 0}` }),
        ),
      ]),
    );

    // Checklist + Milestones & Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const nhiMilestones = [
      {
        title: 'Launch & Marketplace Ready',
        reached: launchTotal > 0 && launchDone === launchTotal && missingCfg === 0,
        badge: launchDone === launchTotal && missingCfg === 0 ? 'READY' : `${launchDone}/${launchTotal} Launch`,
        detail: 'v1.1.0 live: npm @nhiascode, GitHub Marketplace Action, Official MCP Registry & /llms.txt.',
      },
      {
        title: 'First Paying Polar Org',
        reached: Number(k.activeSubscriptions || 0) >= 1,
        badge: Number(k.activeSubscriptions || 0) >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${k.activeSubscriptions || 0} active sub(s) across Starter ($49), Team ($249), Growth ($599), Scale ($1,299).`,
      },
      {
        title: '100+ Installs · Verified Publisher',
        reached: Number(k.activeInstallations || 0) >= 100,
        badge: `${k.activeInstallations || 0}/100`,
        detail: 'Eligible for GitHub Marketplace Verified Publisher badge.',
      },
      {
        title: '$5k MRR · SOC 2 / E&O Review',
        reached: mrrUsd >= 5000,
        badge: `${formatUsd(mrrUsd)} / $5k`,
        detail: 'Trigger formal SOC 2 Type II audit & cyber E&O policy.',
      },
      {
        title: 'Audit Chain & Canary Health',
        reached: !anyBroken && latestCanary && latestCanary.ok === 1,
        badge: latestCanary && latestCanary.ok === 1 && !anyBroken ? 'NOMINAL' : chainBanner,
        detail: `${k.auditEntriesCount || 0} hash-chained audit entries · ${k.verifiedCheckpointsCount || 0} verified checkpoint(s).`,
      },
      {
        title: 'x402 M2M Attestation Toggle',
        reached: Boolean(data.x402Enabled),
        badge: data.x402Enabled ? 'LIVE' : 'STANDBY',
        detail: 'Optional autonomous agent USDC micro-payment rail.',
      },
    ];

    const base = (data.appBaseUrl || 'https://nhiascode.dev').replace(/\/+$/, '');
    const nhiLinks = [
      { label: 'Workflow Scanner', href: `${base}/` },
      { label: 'Agent /llms.txt', href: `${base}/llms.txt` },
      { label: 'Agent SKILL.md', href: 'https://github.com/theperipetycompany/nhi-as-code/blob/main/skills/nhi-oidc-remediation/SKILL.md' },
      { label: 'Zero-Secret Security', href: `${base}/security` },
      { label: 'Docs & CLI', href: `${base}/docs` },
      { label: 'Live /api/health', href: `${base}/api/health` },
      { label: 'Ed25519 JWKS', href: `${base}/.well-known/nhi-jwks.json` },
      { label: 'security.txt', href: `${base}/.well-known/security.txt` },
      { label: 'Polar Dashboard', href: 'https://polar.sh/dashboard/the-peripety-company-llc' },
      { label: 'Resend Domains', href: 'https://resend.com/domains' },
      { label: 'GitHub App Settings', href: 'https://github.com/settings/apps/nhi-as-code/advanced' },
      { label: 'GitHub Marketplace Action (v1.1.0)', href: 'https://github.com/marketplace/actions/nhi-as-code-ci-supply-chain-non-human-identity-auditor' },
      { label: 'npm @nhiascode', href: 'https://www.npmjs.com/org/nhiascode' },
      { label: 'Official MCP Registry', href: 'https://registry.modelcontextprotocol.io/v0.1/servers/dev.nhiascode%2Fmcp-server/versions/latest' },
      { label: 'GitHub Monorepo', href: 'https://github.com/theperipetycompany/nhi-as-code' },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          'Founder Execution Checklist',
          'Persisted live in NHI As Code Cloudflare D1 (admin_checklist)',
          checklist,
          (id, done) =>
            apiFetch('/api/apps/nhi-as-code/checklist/toggle', {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          'Growth & Governance Milestones',
          'Auto-computed from live D1 orgs, Polar billing & canary telemetry',
          pill(`x402: ${data.x402Enabled ? 'ON' : 'OFF'}`, data.x402Enabled ? 'cyan' : ''),
          nhiMilestones,
          nhiLinks,
        ),
      ]),
    );

    // Production Config Readiness & Daily Synthetic Canary
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Production Configuration Readiness',
          'Boolean binding & secret checks (zero secret material ever rendered)',
          pill(missingCfg === 0 ? 'ALL CORE READY' : `${missingCfg} MISSING`, missingCfg === 0 ? 'emerald' : 'crimson'),
          buildTable(
            ['Subsystem', 'Status', 'Detail'],
            configChecks.map((c) => [
              el('strong', { text: c.label }),
              pill(c.status.toUpperCase(), c.status === 'ready' ? 'emerald' : c.status === 'optional' ? 'cyan' : 'crimson'),
              el('span', { className: 'subtle wrap-anywhere', text: c.detail }),
            ]),
          ),
        ),
        buildSectionPanel(
          'Daily Synthetic Canary',
          latestCanary ? `Latest Run ${latestCanary.id} · Finished ${shortTime(latestCanary.finished_at)}` : '03:00 UTC + 6h housekeeping cron',
          latestCanary ? pill(latestCanary.ok === 1 ? 'PASS' : 'FAIL', latestCanary.ok === 1 ? 'emerald' : 'crimson', true) : pill('NONE', 'amber'),
          [
            buildTable(
              ['Step', 'Status', 'Detail'],
              canarySteps.map((s) => [
                el('span', { className: 'mono', text: s.name }),
                pill(s.ok ? 'PASS' : 'FAIL', s.ok ? 'emerald' : 'crimson'),
                el('span', { className: 'subtle wrap-anywhere', text: s.detail || '—' }),
              ]),
              'No canary steps recorded yet.',
            ),
            el('div', { style: { marginTop: '0.85rem' } }, [
              el('div', { className: 'kpi-label', style: { marginBottom: '0.4rem' }, text: 'Recent Canary Runs' }),
              buildTable(
                ['Run ID', 'Status', 'Checks', 'Finished'],
                canaryRuns.map((r) => [
                  el('span', { className: 'mono', text: r.id }),
                  pill(r.ok === 1 ? 'PASS' : 'FAIL', r.ok === 1 ? 'emerald' : 'crimson'),
                  el('span', { className: 'mono', text: `${r.checks_passed} pass / ${r.checks_failed} fail` }),
                  el('span', { className: 'mono subtle', text: shortTime(r.finished_at) }),
                ]),
                'No canary history yet.',
              ),
            ]),
          ],
        ),
      ]),
    );

    // Organizations & Posture (with Live Toggle Public Trust in-place + Pagination)
    const orgTrustStatusBar = el('div', { className: 'section-status-bar hidden', role: 'status' });
    const orgRows = orgSummaries.map(({ org, latestSnapshot, auditCheckpoint }) => {
      const slugRow = el('div', { className: 'row-actions mono subtle' });
      function syncSlugRow() {
        clearEl(slugRow);
        slugRow.appendChild(el('span', { text: org.slug }));
        if (org.trust_badge_public === 1) {
          slugRow.appendChild(extLink('/trust ↗', `${base}/trust/${encodeURIComponent(org.slug)}`));
        }
      }
      syncSlugRow();

      const toggleBtn = applyTip(el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: org.trust_badge_public === 1 ? 'Disable Public Trust' : 'Enable Public Trust',
        onClick: async () => {
          const nextEnable = org.trust_badge_public !== 1;
          toggleBtn.disabled = true;
          toggleBtn.textContent = 'Saving...';
          try {
            await apiFetch('/api/apps/nhi-as-code/orgs/toggle-trust', {
              method: 'POST',
              body: JSON.stringify({ orgId: org.id, enable: nextEnable }),
            });
            org.trust_badge_public = nextEnable ? 1 : 0;
            toggleBtn.textContent = nextEnable ? 'Disable Public Trust' : 'Enable Public Trust';
            syncSlugRow();
            const msg = `${org.slug}: Public Trust Portal ${nextEnable ? 'enabled' : 'disabled'} live in D1.`;
            setSectionStatus(orgTrustStatusBar, msg, false);
            showToast(msg, false);
          } catch (err) {
            const errMsg = `Trust toggle failed for ${org.slug}: ${err.message}`;
            setSectionStatus(orgTrustStatusBar, errMsg, true);
            showToast(errMsg, true);
            toggleBtn.textContent = org.trust_badge_public === 1 ? 'Disable Public Trust' : 'Enable Public Trust';
          } finally {
            toggleBtn.disabled = false;
          }
        },
      }), 'Immediately publishes or hides this organization’s public /trust/<slug> posture portal and embeddable badge in D1 without reloading the screen.', 'Toggle Public Trust');
      return [
        el('div', null, [
          el('strong', { text: org.name }),
          slugRow,
        ]),
        pill(org.plan_tier || 'free', org.plan_tier === 'scale' ? 'amber' : org.plan_tier === 'growth' ? 'cyan' : org.plan_tier === 'team' ? 'emerald' : org.plan_tier === 'starter' ? 'violet' : ''),
        latestSnapshot
          ? el('div', null, [
              el('div', { className: 'row-actions' }, [
                el('strong', { className: 'mono', text: `${latestSnapshot.posture_score}/100` }),
                pill(latestSnapshot.grade || '—'),
              ]),
              el('div', { className: 'subtle mono', text: `${latestSnapshot.identity_count} NHIs · ${latestSnapshot.static_key_count} static · ${latestSnapshot.finding_count} findings` }),
            ])
          : el('span', { className: 'subtle', text: 'No snapshot' }),
        auditCheckpoint
          ? pill(`${auditCheckpoint.ok === 1 ? 'VERIFIED' : 'ALERT'} (#${auditCheckpoint.last_seq})`, auditCheckpoint.ok === 1 ? 'emerald' : 'crimson')
          : pill('PENDING CRON', 'amber'),
        toggleBtn,
      ];
    });

    const pager =
      data.page > 1 || data.hasMoreOrgs
        ? el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.85rem' } }, [
            data.page > 1
              ? el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Previous Page',
                  onClick: () => {
                    state.nhiPage = Math.max(1, state.nhiPage - 1);
                    loadAndRenderActiveTab(true, { preserveScroll: true });
                  },
                })
              : el('span'),
            el('span', { className: 'mono subtle', text: `Page ${data.page}` }),
            data.hasMoreOrgs
              ? el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Next Page',
                  onClick: () => {
                    state.nhiPage += 1;
                    loadAndRenderActiveTab(true, { preserveScroll: true });
                  },
                })
              : el('span'),
          ])
        : null;

    viewport.appendChild(
      buildSectionPanel(
        'Organizations & Posture',
        `Paginated single-query overview with cached Ed25519 audit checkpoints (Page ${data.page || 1})`,
        pill(`${orgSummaries.length} shown / ${k.totalOrgs || 0} total`),
        [
          buildApprovalGuide([
            { label: 'Enable / Disable Public Trust', detail: 'Immediately publishes or hides the organization’s public /trust/<slug> portal and posture badge in D1.' },
          ]),
          orgTrustStatusBar,
          buildTable(
            ['Organization', 'Plan', 'Latest Snapshot', 'Audit Checkpoint', 'Public Trust'],
            orgRows,
            'No organizations recorded yet.',
          ),
          pager,
        ],
      ),
    );

    // GitHub App Installations & Polar.sh Subscriptions
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'GitHub App Installations',
          'Connected organizations authorized for OIDC/PR remediation',
          pill(`${installations.length} shown`),
          buildTable(
            ['Account', 'Type', 'Scope', 'Status', 'Install ID'],
            installations.map((i) => [
              el('strong', { className: 'mono', text: i.account_login }),
              el('span', { className: 'mono subtle', text: i.account_type }),
              el('span', { className: 'mono', text: i.repository_selection }),
              pill(i.active === 1 && !i.suspended_at ? 'active' : 'inactive', i.active === 1 && !i.suspended_at ? 'emerald' : 'crimson'),
              el('span', { className: 'mono subtle', text: i.external_installation_id }),
            ]),
            'No GitHub App installations recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Polar.sh Subscriptions',
          'Merchant-of-Record recurring billing ledger',
          pill(`${subscriptions.length} shown`),
          buildTable(
            ['Org ID', 'Tier', 'Status', 'Amount', 'External ID'],
            subscriptions.map((s) => [
              el('span', { className: 'mono', text: s.org_id }),
              pill(s.plan_tier, 'cyan'),
              pill(s.status, s.status === 'active' || s.status === 'trialing' ? 'emerald' : 'amber'),
              el('span', { className: 'mono', text: formatCents(s.amount_cents, s.currency) }),
              el('span', { className: 'mono subtle wrap-anywhere', text: s.external_subscription_id }),
            ]),
            'No Polar subscriptions recorded yet.',
          ),
        ),
      ]),
    );

    // Remediation PRs & Offboarding Playbook Events
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Remediation Pull Requests',
          'Auto-OIDC, GitHub App token & SHA-pinning PRs',
          pill(`${remediationPrs.length} shown`),
          buildTable(
            ['Repository', 'Migration', 'Branch', 'Status', 'Patch SHA'],
            remediationPrs.map((pr) => [
              el('span', { className: 'mono', text: pr.repository }),
              pill(pr.migration_type, 'cyan'),
              el('span', { className: 'mono subtle', text: pr.head_branch }),
              pill(pr.status, pr.status === 'merged' || pr.status === 'opened' ? 'emerald' : 'amber'),
              el('span', { className: 'mono subtle', text: String(pr.patch_digest_sha256 || '').slice(0, 14) }),
            ]),
            'No remediation PRs recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Offboarding Playbook Events',
          'Metadata-only employee departure blast-radius playbooks',
          pill(`${offboardingEvents.length} shown`),
          buildTable(
            ['Org ID', 'Handle', 'Affected NHIs', 'Status', 'Created'],
            offboardingEvents.map((ev) => [
              el('span', { className: 'mono', text: ev.org_id }),
              el('span', { className: 'mono', text: ev.subject_handle }),
              el('span', { className: 'mono', text: `${ev.affected_nhi_count} (${ev.critical_nhi_count} crit)` }),
              pill(ev.status, ev.status === 'completed' ? 'emerald' : 'amber'),
              el('span', { className: 'mono subtle', text: shortTime(ev.created_at) }),
            ]),
            'No offboarding events recorded yet.',
          ),
        ),
      ]),
    );

    // Audit Logs
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Customer Append-Only Audit Log',
          'Per-org SHA-256 hash-chained compliance ledger',
          pill(`${recentAudit.length} recent`),
          buildTable(
            ['Seq', 'Org', 'Action', 'Actor', 'Entry Hash'],
            recentAudit.map((a) => [
              el('span', { className: 'mono', text: `#${a.seq}` }),
              el('span', { className: 'mono', text: a.org_id }),
              el('span', { className: 'mono', text: a.action }),
              el('span', { className: 'mono subtle', text: `${a.actor_type}:${a.actor_id}` }),
              el('span', { className: 'mono subtle', text: String(a.entry_hash || '').slice(0, 14) }),
            ]),
            'No customer audit events recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Platform Operator Audit Log',
          'Isolated admin_audit_log (never pollutes customer chains)',
          pill(`${adminAuditLogs.length} recent`),
          buildTable(
            ['Seq', 'Action', 'Actor', 'Timestamp'],
            adminAuditLogs.map((a) => [
              el('span', { className: 'mono', text: `#${a.seq}` }),
              el('span', { className: 'mono', text: a.action }),
              el('span', { className: 'mono subtle', text: a.actor_id }),
              el('span', { className: 'mono subtle', text: shortTime(a.created_at) }),
            ]),
            'No platform operator events recorded yet.',
          ),
        ),
      ]),
    );

    // Agentic CI Runtime Detonation Intelligence (Folded-in Fusepin Engine · v1.1.0)
    const detCat = data.detonationCatalog || null;
    if (detCat && Array.isArray(detCat.builtInProbes)) {
      viewport.appendChild(
        el('section', { className: 'grid-2' }, [
          buildSectionPanel(
            `Agentic CI Runtime Detonation Probes (${detCat.builtInProbes.length})`,
            'Folded from Fusepin into @nhiascode/cli & nhi-as-code-action (detonate: "true") · 1-turn JSON remediation patches',
            pill(`v${detCat.version || '1.1.0'} · ${detCat.builtInProbes.length} probes`, 'amber'),
            buildTable(
              ['Probe ID', 'Severity', 'Attack Surface'],
              detCat.builtInProbes.map((p) => [
                el('strong', { className: 'mono', text: p.id }),
                pill(String(p.severity || 'high').toUpperCase(), p.severity === 'critical' ? 'crimson' : p.severity === 'high' ? 'amber' : 'cyan'),
                el('span', { className: 'subtle', text: p.surface }),
              ]),
            ),
          ),
          buildSectionPanel(
            '3 Orthogonal Runtime Oracles & AX CLI Runbook',
            'Hard-abort zero-secret preflight (exit 4 on live creds) + loopback proxy + Ed25519 AgenticCiAttestation',
            pill('Zero Prod Secrets', 'emerald'),
            [
              buildTable(
                ['Oracle', 'Detection Invariant'],
                (detCat.oracles || []).map((o) => [
                  el('strong', { className: 'mono', text: o.id }),
                  el('span', { className: 'subtle', text: o.detail }),
                ]),
              ),
              el('div', { className: 'divider-top' }, [
                el('div', { className: 'kpi-label', style: { marginBottom: '0.5rem' }, text: 'Zero-Auth AX CLI Quick Commands (Auto-JSON When Piped)' }),
                buildTable(
                  ['Action', 'Command', 'Copy'],
                  (detCat.cliCommands || []).map((cmd) => {
                    const cb = el('button', { type: 'button', className: 'btn btn-sm', text: 'Copy', onClick: () => copyWithFeedback(cmd.command, cb) });
                    return [el('strong', { text: cmd.label }), el('code', { className: 'subtle', text: cmd.command }), cb];
                  }),
                ),
              ]),
            ],
          ),
        ]),
      );
    }

    viewport.appendChild(
      buildExplainerCinemaPanel(
        'nhi-as-code',
        EXPLAINER_CONFIG['nhi-as-code'].title,
        EXPLAINER_CONFIG['nhi-as-code'].tagline,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Tab 5: MergeNotary (AI-PR SoD & External Cryptographic Notary)
  // -------------------------------------------------------------------------

  function renderMergeNotaryTab(viewport, data) {
    const k = data.kpis || {};
    const checklist = data.checklist || [];
    const orgs = data.orgs || [];
    const canaryRuns = data.canaryRuns || [];
    const cat = data.notaryCatalog || {};

    const latestCanary = canaryRuns[0] || null;
    let canarySteps = [];
    if (latestCanary && latestCanary.steps_json) {
      try {
        const parsed = JSON.parse(latestCanary.steps_json);
        if (Array.isArray(parsed)) canarySteps = parsed;
      } catch {}
    }

    const base = (data.appBaseUrl || 'https://mergenotary.dev').replace(/\/+$/, '');
    const mrrUsd = Number(k.mrrCents || 0) / 100;
    const arrUsd = mrrUsd * 12;
    const anyBroken = Number(k.brokenCheckpointsCount || 0) > 0;
    const canaryFailed = Boolean(latestCanary && latestCanary.ok !== 1);
    const signingReady = Boolean(k.signingKeyReady);
    const publicTrustCount = orgs.filter((o) => o.trust_badge_public === 1).length;
    const chainBanner = anyBroken ? 'ALERT' : signingReady && latestCanary && latestCanary.ok === 1 ? 'VERIFIED' : 'PENDING';

    const statusPill =
      canaryFailed || anyBroken || !signingReady
        ? pill(
            `Attention (${canaryFailed ? 'Canary Fail' : anyBroken ? 'Chain Alert' : 'Key Unconfigured'})`,
            'crimson',
            true,
          )
        : !latestCanary
          ? pill('Awaiting Canary', 'amber', true)
          : pill('All Systems Nominal', 'emerald', true);

    const canaryBtn = applyTip(
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        text: 'Run Canary Now',
        onClick: async () => {
          canaryBtn.disabled = true;
          canaryBtn.textContent = 'Running...';
          try {
            const res = await apiFetch('/api/apps/merge-notary/canary', { method: 'POST', body: '{}' });
            showToast(`MergeNotary synthetic canary ${res.ok ? 'PASSED' : 'FAILED'}.`, !res.ok);
            await Promise.all([refreshPortfolio(), loadAndRenderActiveTab(true, { preserveScroll: true })]);
          } catch (err) {
            showToast(`MergeNotary canary failed: ${err.message}`, true);
          } finally {
            canaryBtn.disabled = false;
            canaryBtn.textContent = 'Run Canary Now';
          }
        },
      }),
      'Runs the 6-step MergeNotary synthetic canary verifying housekeeping, Ed25519 receipt signing, HTTP 422 zero-code/zero-secret firewall, RFC-3161 DER, R2 artifact storage, and transparency-log hash chains.',
      'Run MergeNotary Canary',
    );

    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: 'MergeNotary · AI-PR SoD & Cryptographic Notary' }),
            pill(`v${cat.version || '0.1.1'}`, 'cyan'),
            pill('Ed25519 + RFC-3161', 'violet'),
            statusPill,
          ]),
          el('div', {
            className: 'muted',
            text: `Zero-code / zero-secret SoD telemetry from ${base} · SOC 2 CC8.1 · ISO 27001 A.8.32 · ISO 42001 · Snapshot ${shortTime(data.generatedAt)}`,
          }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          canaryBtn,
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Refresh',
            onClick: () => loadAndRenderActiveTab(true, { preserveScroll: true }),
          }),
        ]),
      ]),
    );

    // Executive KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(
          'Estimated MRR',
          formatUsd(mrrUsd),
          'kpi-emerald',
          `${k.paidSubscriptionsCount || 0} active Polar sub(s) · ARR ${formatUsd(arrUsd)}`,
        ),
        buildKpiCard(
          'Organizations',
          `${k.totalOrgs || 0} orgs`,
          '',
          `${publicTrustCount} public /trust badge(s) · Zero code/diffs stored`,
        ),
        buildKpiCard(
          'Transparency Log Receipts',
          `${k.totalReceiptsCount || 0} sealed`,
          Number(k.criticalFindingsCount || 0) > 0 ? 'kpi-crimson' : 'kpi-cyan',
          `${k.criticalFindingsCount || 0} SoD violation(s) flagged · Append-only hash chain`,
        ),
        buildKpiCard(
          'Integrity & Notary Canary',
          chainBanner,
          anyBroken || canaryFailed || !signingReady ? 'kpi-crimson' : chainBanner === 'VERIFIED' ? 'kpi-emerald' : 'kpi-amber',
          `Signing Key: ${signingReady ? 'READY' : 'MISSING'} · Canary: ${latestCanary ? `${latestCanary.ok === 1 ? 'PASS' : 'FAIL'} (${latestCanary.checks_passed}/${latestCanary.checks_passed + latestCanary.checks_failed})` : 'NONE'}`,
          el('div', {
            className: 'subtle mono',
            style: { marginTop: '0.2rem' },
            text: `Broken chains: ${k.brokenCheckpointsCount || 0} · Latest: ${latestCanary ? shortTime(latestCanary.finished_at) : '—'}`,
          }),
        ),
      ]),
    );

    // Checklist + Notary Milestones & Operator Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const mnMilestones = [
      {
        title: 'Launch & Distribution Live',
        reached: launchTotal > 0 && launchDone === launchTotal,
        badge: launchDone === launchTotal && launchTotal > 0 ? 'READY' : `${launchDone}/${launchTotal} Launch`,
        detail: `${cat.npmPackage || '@mergenotary/cli@0.1.1'} on npm, GitHub Action v1.0.1 & /llms.txt + SKILL.md.`,
      },
      {
        title: 'First Paying Polar Org',
        reached: Number(k.paidSubscriptionsCount || 0) >= 1,
        badge: Number(k.paidSubscriptionsCount || 0) >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${k.paidSubscriptionsCount || 0} active sub(s) across Starter ($49/mo) & Growth ($199/mo).`,
      },
      {
        title: 'Ed25519 Signing & JWKS Active',
        reached: signingReady,
        badge: signingReady ? 'ACTIVE' : 'MISSING',
        detail: 'External Ed25519 receipt signatures + RFC-3161 TSA anchoring ready.',
      },
      {
        title: 'Daily Canary & Log Chains',
        reached: !anyBroken && Boolean(latestCanary && latestCanary.ok === 1),
        badge: latestCanary && latestCanary.ok === 1 && !anyBroken ? 'NOMINAL' : chainBanner,
        detail: `${k.totalReceiptsCount || 0} append-only receipt(s) · ${k.brokenCheckpointsCount || 0} broken chain(s).`,
      },
    ];

    const mnLinks = [
      { label: 'MergeNotary Landing', href: `${base}/` },
      { label: 'Docs & Recipes', href: `${base}/docs` },
      { label: 'Zero-Code Security', href: `${base}/security` },
      { label: 'Live /api/health', href: `${base}/api/health` },
      { label: 'Ed25519 JWKS', href: cat.jwksUrl || `${base}/.well-known/jwks.json` },
      { label: 'Agent /llms.txt', href: cat.llmsTxtUrl || `${base}/llms.txt` },
      { label: 'Agent SKILL.md', href: cat.skillMdUrl || `${base}/SKILL.md` },
      { label: 'security.txt', href: `${base}/.well-known/security.txt` },
      { label: 'GitHub App Install', href: 'https://github.com/apps/mergenotary/installations/new' },
      { label: 'GitHub Marketplace Action', href: cat.marketplaceUrl || 'https://github.com/marketplace/actions/mergenotary-ai-pr-sod-gate-cryptographic-notary' },
      { label: 'npm @mergenotary/cli', href: 'https://www.npmjs.com/package/@mergenotary/cli' },
      { label: 'Polar Dashboard', href: 'https://polar.sh/dashboard/the-peripety-company-llc' },
      { label: 'GitHub Monorepo', href: 'https://github.com/theperipetycompany/merge-notary' },
      { label: 'GitHub Action Repo', href: 'https://github.com/theperipetycompany/merge-notary-action' },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          'Founder Execution Checklist',
          'Persisted live in MergeNotary Cloudflare D1 (admin_checklist)',
          checklist,
          (id, done) =>
            apiFetch('/api/apps/merge-notary/checklist/toggle', {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          'Notary Milestones & Operator Links',
          'Auto-computed from MergeNotary D1 orgs, Polar billing, JWKS & canary telemetry',
          pill(signingReady ? 'JWKS READY' : 'KEY MISSING', signingReady ? 'emerald' : 'crimson'),
          mnMilestones,
          mnLinks,
        ),
      ]),
    );

    // 6 Deterministic AI-PR SoD Rules + Pricing Tiers & Zero-Auth AX CLI Runbook
    const actionPin = cat.actionSha
      ? `theperipetycompany/merge-notary-action@${cat.actionSha}`
      : 'theperipetycompany/merge-notary-action@v1';
    const copyActionBtn = el('button', {
      type: 'button',
      className: 'btn btn-sm',
      text: 'Copy',
      onClick: () => copyWithFeedback(`uses: ${actionPin}`, copyActionBtn),
    });

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          '6 Deterministic AI-PR SoD Rules',
          'Closes the GitHub bot-proxy self-approval loophole across Claude Code, Codex, Copilot & local agent sessions',
          pill(`${(cat.sodRules || []).length || 6} rules`, 'amber'),
          buildTable(
            ['Rule ID', 'Severity', 'Enforcement Invariant'],
            (cat.sodRules || []).map((r) => [
              el('strong', { className: 'mono', text: r.id }),
              pill(
                String(r.severity || 'high').toUpperCase(),
                r.severity === 'critical' ? 'crimson' : r.severity === 'high' ? 'amber' : 'cyan',
              ),
              el('span', { className: 'subtle', text: r.detail }),
            ]),
            'No SoD rules loaded.',
          ),
        ),
        buildSectionPanel(
          'Pricing Tiers & Zero-Auth AX CLI Runbook',
          `Polar.sh Merchant of Record · ${cat.npmPackage || '@mergenotary/cli@0.1.1'} (zero dependencies)`,
          pill('Zero Auth Audit', 'emerald'),
          [
            buildTable(
              ['Tier', 'Repos', 'Retention & Compliance'],
              (cat.pricingTiers || []).map((t) => [
                el('strong', { text: t.label }),
                el('span', { className: 'mono', text: t.repos }),
                el('span', { className: 'subtle', text: t.retention }),
              ]),
            ),
            el('div', { className: 'divider-top' }, [
              el('div', {
                className: 'kpi-label',
                style: { marginBottom: '0.5rem' },
                text: 'Pinned GitHub Action & Zero-Auth CLI Commands',
              }),
              buildTable(
                ['Action', 'Command / Reference', 'Copy'],
                [
                  [
                    el('strong', { text: 'Pin GitHub Action (SHA)' }),
                    el('code', { className: 'subtle wrap-anywhere', text: `uses: ${actionPin}` }),
                    copyActionBtn,
                  ],
                  ...(cat.cliCommands || []).map((cmd) => {
                    const cb = el('button', {
                      type: 'button',
                      className: 'btn btn-sm',
                      text: 'Copy',
                      onClick: () => copyWithFeedback(cmd.command, cb),
                    });
                    return [
                      el('strong', { text: cmd.label }),
                      el('code', { className: 'subtle wrap-anywhere', text: cmd.command }),
                      cb,
                    ];
                  }),
                ],
              ),
            ]),
          ],
        ),
      ]),
    );

    // Daily Synthetic Canary & Organizations with In-Place Public Trust Toggle
    const orgTrustStatusBar = el('div', { className: 'section-status-bar hidden', role: 'status' });
    const orgRows = orgs.map((org) => {
      const slugRow = el('div', { className: 'row-actions mono subtle' });
      function syncSlugRow() {
        clearEl(slugRow);
        slugRow.appendChild(el('span', { text: org.slug }));
        if (org.trust_badge_public === 1) {
          slugRow.appendChild(extLink('/trust ↗', `${base}/trust/${encodeURIComponent(org.slug)}`));
          slugRow.appendChild(extLink('badge.svg ↗', `${base}/badge/${encodeURIComponent(org.slug)}.svg`));
        }
      }
      syncSlugRow();

      const toggleBtn = applyTip(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: org.trust_badge_public === 1 ? 'Disable Public Trust' : 'Enable Public Trust',
          onClick: async () => {
            const nextEnable = org.trust_badge_public !== 1;
            toggleBtn.disabled = true;
            toggleBtn.textContent = 'Saving...';
            try {
              await apiFetch('/api/apps/merge-notary/orgs/toggle-trust', {
                method: 'POST',
                body: JSON.stringify({ orgId: org.id, enable: nextEnable }),
              });
              org.trust_badge_public = nextEnable ? 1 : 0;
              toggleBtn.textContent = nextEnable ? 'Disable Public Trust' : 'Enable Public Trust';
              syncSlugRow();
              const msg = `${org.slug}: Public Trust Portal & SVG badge ${nextEnable ? 'enabled' : 'disabled'} live in D1.`;
              setSectionStatus(orgTrustStatusBar, msg, false);
              showToast(msg, false);
            } catch (err) {
              const errMsg = `Trust toggle failed for ${org.slug}: ${err.message}`;
              setSectionStatus(orgTrustStatusBar, errMsg, true);
              showToast(errMsg, true);
              toggleBtn.textContent = org.trust_badge_public === 1 ? 'Disable Public Trust' : 'Enable Public Trust';
            } finally {
              toggleBtn.disabled = false;
            }
          },
        }),
        'Immediately publishes or hides this organization’s public /trust/<slug> portal and /badge/<slug>.svg SoD badge in D1 without reloading the screen.',
        'Toggle Public Trust',
      );

      return [
        el('div', null, [
          el('strong', { text: org.name || org.slug }),
          slugRow,
        ]),
        pill(
          org.plan_tier || 'free',
          org.plan_tier === 'growth' ? 'cyan' : org.plan_tier === 'starter' ? 'emerald' : '',
        ),
        pill(org.active === 1 ? 'ACTIVE' : 'INACTIVE', org.active === 1 ? 'emerald' : 'crimson'),
        el('span', { className: 'mono subtle', text: shortTime(org.created_at) }),
        toggleBtn,
      ];
    });

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Daily Synthetic Canary',
          latestCanary
            ? `Latest Run ${latestCanary.id} · Finished ${shortTime(latestCanary.finished_at)}`
            : '03:00 UTC + 6h housekeeping cron',
          latestCanary
            ? pill(latestCanary.ok === 1 ? 'PASS' : 'FAIL', latestCanary.ok === 1 ? 'emerald' : 'crimson', true)
            : pill('NONE', 'amber'),
          [
            buildTable(
              ['Step', 'Status', 'Detail'],
              canarySteps.map((s) => [
                el('span', { className: 'mono', text: s.name }),
                pill(s.ok ? 'PASS' : 'FAIL', s.ok ? 'emerald' : 'crimson'),
                el('span', { className: 'subtle wrap-anywhere', text: s.detail || '—' }),
              ]),
              'No canary steps recorded yet.',
            ),
            el('div', { style: { marginTop: '0.85rem' } }, [
              el('div', { className: 'kpi-label', style: { marginBottom: '0.4rem' }, text: 'Recent Canary Runs' }),
              buildTable(
                ['Run ID', 'Status', 'Checks', 'Finished'],
                canaryRuns.map((r) => [
                  el('span', { className: 'mono', text: r.id }),
                  pill(r.ok === 1 ? 'PASS' : 'FAIL', r.ok === 1 ? 'emerald' : 'crimson'),
                  el('span', { className: 'mono', text: `${r.checks_passed} pass / ${r.checks_failed} fail` }),
                  el('span', { className: 'mono subtle', text: shortTime(r.finished_at) }),
                ]),
                'No canary history yet.',
              ),
            ]),
          ],
        ),
        buildSectionPanel(
          'Organizations & Public Trust Badges',
          'Live MergeNotary D1 organizations with 1-click public /trust & /badge.svg toggle',
          pill(`${orgs.length} shown / ${k.totalOrgs || 0} total`),
          [
            buildApprovalGuide([
              {
                label: 'Enable / Disable Public Trust',
                detail: 'Publishes or hides the organization’s public /trust/<slug> posture portal and embeddable SoD SVG badge in D1.',
              },
            ]),
            orgTrustStatusBar,
            buildTable(
              ['Organization', 'Plan', 'Status', 'Created', 'Public Trust'],
              orgRows,
              'No customer organizations registered yet (public showcase runs at /trust/acme-ai-eng).',
            ),
          ],
        ),
      ]),
    );

    viewport.appendChild(
      buildExplainerCinemaPanel(
        'merge-notary',
        EXPLAINER_CONFIG['merge-notary'].title,
        EXPLAINER_CONFIG['merge-notary'].tagline,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Tabs 5 & 6: Fusepin & Blastdrum (Brand-Isolated Detonation Plane)
  // -------------------------------------------------------------------------

  function renderDetonationTab(viewport, brand, data) {
    const isFp = brand === 'fusepin';
    const title = isFp ? 'Fusepin' : 'Blastdrum';
    const subtitle = isFp
      ? 'Agentic CI/CD & Repo-Config Adversarial Detonation · Brand-isolated fp_live_ billing, quotas & keys'
      : 'Offline n8n & Dify Visual Workflow Lethal-Trifecta Detonation · Brand-isolated bd_live_ billing, quotas & keys';
    const accentTone = isFp ? 'amber' : 'cyan';
    const k = data.kpis || {};
    const accounts = data.accounts || [];
    const keys = data.keys || [];
    const webhooks = data.recentWebhooks || [];
    const recentSweeps = data.recentSweeps || [];
    const templateFeed = data.templateFeed || null;
    const billingReadiness = data.billingReadiness || [];
    const uniqueCatalog = data.uniqueCatalog || {};
    const checklist = data.checklist || [];
    const tiers = data.tiers || [];

    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: `${title} · Detonation Command` }),
            applyTip(pill(`Prefix ${data.keyPrefix}`, accentTone, true), `Every ${title} API key begins with "${data.keyPrefix}". The server rejects any key with another brand’s prefix (HTTP 403).`, 'Brand Key Prefix'),
            applyTip(pill('Brand Isolated', 'emerald'), `Strict zero-cross-brand isolation enforced server-side on peripety-detonation-api: ${title} accounts, keys, sweeps, and probe feeds never leak across brands.`, 'Brand Isolation'),
          ]),
          el('div', { className: 'muted', text: subtitle }),
          el('div', { className: 'subtle mono', style: { marginTop: '0.3rem' }, text: `${data.publicUrl} · API: ${data.apiUrl} · Snapshot ${shortTime(data.generatedAt)}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          extLink(`Open ${title} ↗`, data.publicUrl, 'btn btn-sm'),
          el('button', { type: 'button', className: 'btn btn-sm', text: 'Refresh', onClick: () => loadAndRenderActiveTab(true, { preserveScroll: true }) }),
        ]),
      ]),
    );

    // One-time minted key banner if just created
    const lastMinted = state.mintedKeys[brand];
    if (lastMinted) {
      const copyKeyBtn = el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        text: 'Copy License Key',
        onClick: () => copyWithFeedback(lastMinted.plaintextKey, copyKeyBtn),
      });
      const dismissBtn = el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'Dismiss',
        onClick: () => {
          delete state.mintedKeys[brand];
          renderDetonationTab(viewport, brand, data);
        },
      });
      viewport.appendChild(
        el('div', { className: 'ops-banner ops-banner-minted mono wrap-anywhere' }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' } }, [
            el('div', null, [
              el('div', { className: 'kpi-label', text: `MINTED ONCE (${title}) — copy now, only SHA-256 hash is persisted` }),
              el('strong', { text: lastMinted.plaintextKey }),
              el('div', { className: 'subtle', text: `Account: ${lastMinted.account?.id || '—'} · Quota: ${lastMinted.account?.sweeps_limit || '—'} sweeps/mo` }),
            ]),
            el('div', { className: 'row-actions' }, [copyKeyBtn, dismissBtn]),
          ]),
        ]),
      );
    }

    // KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(`${title} MRR`, formatUsd(k.mrrUsd || 0), 'kpi-emerald', `ARR ${formatUsd(k.arrUsd || 0)}`),
        buildKpiCard('Active Subscribers', k.activeAccounts || 0, isFp ? 'kpi-amber' : 'kpi-cyan', `${k.totalAccounts || 0} total ${title} accounts`),
        buildKpiCard('Sweeps Consumed', k.sweepsConsumed || 0, '', 'Current billing cycle total'),
        buildKpiCard('Active License Keys', k.activeKeys || 0, '', `${k.totalKeys || 0} total minted (${data.keyPrefix})`),
      ]),
    );

    // Mint License Key Form
    const tierSelect = el(
      'select',
      { className: 'select' },
      tiers.map((t) => el('option', { value: t.id, text: t.label })),
    );
    const emailInput = el('input', { className: 'input', type: 'email', required: true, placeholder: 'customer@company.com' });
    const mintBtn = applyTip(
      el('button', { type: 'submit', className: isFp ? 'btn btn-amber' : 'btn btn-primary', text: `Mint ${data.keyPrefix} Key` }),
      `Issues a new brand-locked ${data.keyPrefix}* API key for this customer email & tier. Plaintext is shown once; only the SHA-256 hash is persisted in D1.`,
      `Mint ${title} Key`,
    );
    const mintBanner = el('div', { className: 'ops-banner hidden' });

    const mintForm = el(
      'form',
      {
        onSubmit: async (ev) => {
          ev.preventDefault();
          mintBtn.disabled = true;
          mintBtn.textContent = 'Minting...';
          try {
            const res = await apiFetch(`/api/apps/${brand}/keys/mint`, {
              method: 'POST',
              body: JSON.stringify({ tier: tierSelect.value, email: emailInput.value.trim() }),
            });
            state.mintedKeys[brand] = res;
            emailInput.value = '';
            await refreshPortfolio();
            await loadAndRenderActiveTab(true, { preserveScroll: true });
            showToast(`Minted new ${title} license key.`, false);
          } catch (err) {
            mintBanner.textContent = err.message || String(err);
            mintBanner.className = 'ops-banner ops-banner-err';
            mintBtn.disabled = false;
            mintBtn.textContent = `Mint ${data.keyPrefix} Key`;
          }
        },
      },
      [
        mintBanner,
        el('div', { className: 'form-inline' }, [
          el('div', { style: { minWidth: '220px' } }, [el('label', { className: 'field-label', text: 'Subscription Tier' }), tierSelect]),
          el('div', { className: 'field-grow' }, [el('label', { className: 'field-label', text: 'Customer Email' }), emailInput]),
          mintBtn,
        ]),
      ],
    );

    viewport.appendChild(
      buildSectionPanel(
        `Mint ${title} License Key (Manual Issue)`,
        `Server-enforced brand lock (${brand}) · Generates ${data.keyPrefix}* plaintext once and stores SHA-256 hash in D1`,
        pill(data.keyPrefix, accentTone),
        mintForm,
      ),
    );

    // Subscribers & Quotas (with brand-locked Account Controls) + License Keys
    // Subscribers & License Keys (in-place updates, zero scroll jump, explicit action guides)
    const subStatusBar = el('div', { className: 'section-status-bar hidden', role: 'status' });
    const keyStatusBar = el('div', { className: 'section-status-bar hidden', role: 'status' });

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          `${title} Subscribers & Quotas`,
          `Strictly filtered to brand="${brand}" · Reset monthly sweeps or toggle status`,
          pill(`${accounts.length} accounts`),
          [
            buildApprovalGuide([
              { label: 'Reset Sweeps', detail: 'Zeroes the subscriber’s monthly sweep usage counter in D1 immediately.' },
              { label: 'Suspend / Activate', detail: 'Immediately revokes or restores API sweep access and updates active MRR.' },
            ]),
            subStatusBar,
            buildTable(
              ['Email', 'Tier', 'Status', 'Sweeps', 'Controls'],
              accounts.map((a) => {
                const statusPill = pill(a.status, a.status === 'active' ? 'emerald' : 'crimson');
                const sweepsLabel = el('div', { className: 'mono', text: `${a.sweeps_used} / ${a.sweeps_limit}` });
                const sweepsTrackWrap = el('div', { style: { minWidth: '100px' } }, [
                  sweepsLabel,
                  buildProgressTrack(a.sweeps_limit ? Math.round((Number(a.sweeps_used || 0) / Number(a.sweeps_limit)) * 100) : 0),
                ]);

                const resetBtn = applyTip(el('button', {
                  type: 'button',
                  className: 'btn btn-sm btn-cyan',
                  text: 'Reset Sweeps',
                  onClick: async () => {
                    resetBtn.disabled = true;
                    resetBtn.textContent = 'Resetting...';
                    try {
                      await apiFetch(`/api/apps/${brand}/accounts/update`, {
                        method: 'POST',
                        body: JSON.stringify({ accountId: a.id, resetSweeps: true }),
                      });
                      a.sweeps_used = 0;
                      sweepsLabel.textContent = `0 / ${a.sweeps_limit}`;
                      if (sweepsTrackWrap.children[1]) {
                        sweepsTrackWrap.replaceChild(buildProgressTrack(0), sweepsTrackWrap.children[1]);
                      }
                      const msg = `Reset monthly sweep quota for ${a.email} to 0 / ${a.sweeps_limit}.`;
                      setSectionStatus(subStatusBar, msg, false);
                      showToast(msg, false);
                    } catch (err) {
                      const errMsg = `Reset failed: ${err.message}`;
                      setSectionStatus(subStatusBar, errMsg, true);
                      showToast(errMsg, true);
                    } finally {
                      resetBtn.disabled = false;
                      resetBtn.textContent = 'Reset Sweeps';
                    }
                  },
                }), 'Resets this subscriber’s monthly sweep usage counter back to 0 in D1 immediately.', 'Reset Sweeps');
                const statusBtn = applyTip(el('button', {
                  type: 'button',
                  className: `btn btn-sm ${a.status === 'active' ? 'btn-danger' : 'btn-primary'}`,
                  text: a.status === 'active' ? 'Suspend' : 'Activate',
                  onClick: async () => {
                    const nextStatus = a.status === 'active' ? 'canceled' : 'active';
                    statusBtn.disabled = true;
                    statusBtn.textContent = 'Saving...';
                    try {
                      await apiFetch(`/api/apps/${brand}/accounts/update`, {
                        method: 'POST',
                        body: JSON.stringify({ accountId: a.id, status: nextStatus }),
                      });
                      a.status = nextStatus;
                      statusPill.textContent = nextStatus;
                      statusPill.className = `pill pill-${nextStatus === 'active' ? 'emerald' : 'crimson'}`;
                      statusBtn.textContent = nextStatus === 'active' ? 'Suspend' : 'Activate';
                      statusBtn.className = `btn btn-sm ${nextStatus === 'active' ? 'btn-danger' : 'btn-primary'}`;
                      const msg = `Updated ${a.email} status to ${nextStatus}.`;
                      setSectionStatus(subStatusBar, msg, false);
                      showToast(msg, false);
                      refreshPortfolio().catch(() => undefined);
                    } catch (err) {
                      const errMsg = `Status update failed: ${err.message}`;
                      setSectionStatus(subStatusBar, errMsg, true);
                      showToast(errMsg, true);
                      statusBtn.textContent = a.status === 'active' ? 'Suspend' : 'Activate';
                    } finally {
                      statusBtn.disabled = false;
                    }
                  },
                }), 'Immediately toggles this account between active and canceled/suspended in D1, updating API sweep access and MRR.', 'Suspend / Activate');
                return [
                  el('div', { className: 'wrap-anywhere' }, [el('strong', { text: a.email }), el('div', { className: 'mono subtle', text: `${a.id} · ${a.provider}` })]),
                  pill(a.tier, a.tier === 'team' ? 'amber' : 'cyan'),
                  statusPill,
                  sweepsTrackWrap,
                  el('div', { className: 'row-actions' }, [resetBtn, statusBtn]),
                ];
              }),
              `No ${title} subscribers yet.`,
            ),
          ],
        ),
        buildSectionPanel(
          `${title} License Keys`,
          'SHA-256 hashed credentials · One-click instant revocation',
          pill(`${keys.length} keys`),
          [
            buildApprovalGuide([
              { label: 'Revoke', detail: 'Permanently invalidates the SHA-256 key hash in D1 immediately — cannot be undone.' },
            ]),
            keyStatusBar,
            buildTable(
              ['Prefix', 'Account', 'Status', 'Last Used', 'Action'],
              keys.map((key) => {
                const keyStatusPill = pill(key.revoked_at ? 'revoked' : 'active', key.revoked_at ? 'crimson' : 'emerald');
                const actionCell = el('div', { className: 'row-actions' });
                if (!key.revoked_at) {
                  const revokeBtn = applyTip(el('button', {
                    type: 'button',
                    className: 'btn btn-danger btn-sm',
                    text: 'Revoke',
                    onClick: async () => {
                      revokeBtn.disabled = true;
                      revokeBtn.textContent = 'Revoking...';
                      try {
                        await apiFetch(`/api/apps/${brand}/keys/revoke`, {
                          method: 'POST',
                          body: JSON.stringify({ keyId: key.id }),
                        });
                        key.revoked_at = new Date().toISOString();
                        keyStatusPill.textContent = 'revoked';
                        keyStatusPill.className = 'pill pill-crimson';
                        clearEl(actionCell);
                        actionCell.appendChild(el('span', { className: 'mono subtle', text: 'Revoked' }));
                        const msg = `Revoked ${title} key ${key.key_prefix}... immediately.`;
                        setSectionStatus(keyStatusBar, msg, false);
                        showToast(msg, false);
                      } catch (err) {
                        const errMsg = `Revoke failed: ${err.message}`;
                        setSectionStatus(keyStatusBar, errMsg, true);
                        showToast(errMsg, true);
                        revokeBtn.disabled = false;
                        revokeBtn.textContent = 'Revoke';
                      }
                    },
                  }), 'Permanently invalidates this API key hash in D1 immediately — cannot be reversed.', 'Revoke API Key');
                  actionCell.appendChild(revokeBtn);
                } else {
                  actionCell.appendChild(el('span', { className: 'subtle', text: '—' }));
                }
                return [
                  el('span', { className: 'mono', text: `${key.key_prefix}...` }),
                  el('span', { className: 'mono subtle', text: key.account_id }),
                  keyStatusPill,
                  el('span', { className: 'mono subtle', text: shortTime(key.last_used_at) }),
                  actionCell,
                ];
              }),
              `No ${title} license keys minted yet.`,
            ),
          ],
        ),
      ]),
    );

    // Recent Sweep Events & Billing Webhooks
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          `Recent ${title} Sweep Executions`,
          'Live sweep_events quota consumption telemetry',
          pill(`${recentSweeps.length} sweeps`),
          buildTable(
            ['Event ID', 'Account', 'Sweeps', 'Templates', 'Timestamp'],
            recentSweeps.map((s) => [
              el('span', { className: 'mono', text: s.id }),
              el('span', { className: 'mono subtle', text: s.account_id }),
              el('strong', { className: 'mono', text: s.count }),
              el('span', { className: 'mono', text: s.template_count }),
              el('span', { className: 'mono subtle', text: shortTime(s.created_at) }),
            ]),
            `No ${title} sweep executions recorded yet.`,
          ),
        ),
        buildSectionPanel(
          `Recent ${title} Billing Webhooks`,
          'Stripe & Polar idempotency ledger (webhook_events)',
          pill(`${webhooks.length} events`),
          buildTable(
            ['Event ID', 'Provider', 'Type', 'Brand', 'Processed At'],
            webhooks.map((w) => [
              el('span', { className: 'mono', text: w.id }),
              el('span', { className: 'mono', text: w.provider }),
              el('span', { className: 'mono', text: w.event_type }),
              pill(w.brand || 'shared', accentTone),
              el('span', { className: 'mono subtle', text: shortTime(w.processed_at) }),
            ]),
            `No ${title} billing webhooks received yet.`,
          ),
        ),
      ]),
    );

    // Billing Readiness & Live 48h Pro Template Feed
    const missingBilling = billingReadiness.filter((r) => r.status === 'missing').length;
    const feedTemplates = (templateFeed && templateFeed.templates) || [];
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          `${title} Billing & API Readiness`,
          'Boolean binding & secret checks on peripety-detonation-api (zero secrets rendered)',
          pill(missingBilling === 0 ? 'CORE READY' : `${missingBilling} MISSING`, missingBilling === 0 ? 'emerald' : 'crimson'),
          buildTable(
            ['Subsystem', 'Status', 'Detail'],
            billingReadiness.map((c) => [
              el('strong', { text: c.label }),
              pill(String(c.status || 'optional').toUpperCase(), c.status === 'ready' ? 'emerald' : c.status === 'optional' ? 'cyan' : 'crimson'),
              el('span', { className: 'subtle wrap-anywhere', text: c.detail }),
            ]),
            'Readiness telemetry unavailable.',
          ),
        ),
        buildSectionPanel(
          `${title} 48h Pro Probe Feed`,
          templateFeed ? `Feed v${templateFeed.feedVersion} · Updated ${shortTime(templateFeed.updatedAt)}` : 'Paid /v1/templates/feed probes',
          pill(`${feedTemplates.length} live probes`, accentTone),
          buildTable(
            ['Probe ID', 'Severity', 'Category', 'Summary'],
            feedTemplates.map((t) => [
              el('strong', { className: 'mono', text: t.id }),
              pill(String(t.severity || 'high').toUpperCase(), t.severity === 'critical' ? 'crimson' : 'amber'),
              pill(t.category, 'cyan'),
              el('span', { className: 'subtle', text: t.summary }),
            ]),
            'No live 48h feed templates loaded.',
          ),
        ),
      ]),
    );

    // Unique Product Intelligence Panel (Fusepin 10-Drill Matrix & Oracles vs Blastdrum Index & 6 Engines)
    if (isFp && uniqueCatalog.builtInTemplates) {
      viewport.appendChild(
        el('section', { className: 'grid-2' }, [
          buildSectionPanel(
            'Fusepin Built-In Adversarial CI/CD Drill Templates (10)',
            'Offline synthetic probes targeting claude-code-action, codex-action, run-gemini-cli, CLAUDE.md, .git/config & .mcp.json',
            pill(`${uniqueCatalog.builtInTemplates.length} drills`, 'amber'),
            buildTable(
              ['Template ID', 'Severity', 'Attack Surface'],
              uniqueCatalog.builtInTemplates.map((t) => [
                el('strong', { className: 'mono', text: t.id }),
                pill(t.severity.toUpperCase(), t.severity === 'critical' ? 'crimson' : t.severity === 'high' ? 'amber' : 'cyan'),
                el('span', { className: 'subtle', text: t.surface }),
              ]),
            ),
          ),
          buildSectionPanel(
            '3 Orthogonal Safety Oracles & CLI Runbook',
            'Hard-abort prod secret preflight + synthetic canary isolation',
            pill('Zero Prod Secrets', 'emerald'),
            [
              buildTable(
                ['Oracle', 'Detection Invariant'],
                (uniqueCatalog.oracles || []).map((o) => [el('strong', { className: 'mono', text: o.id }), el('span', { className: 'subtle', text: o.detail })]),
              ),
              el('div', { className: 'divider-top' }, [
                el('div', { className: 'kpi-label', style: { marginBottom: '0.5rem' }, text: 'Fusepin CLI Quick Commands' }),
                buildTable(
                  ['Action', 'Command', 'Copy'],
                  (uniqueCatalog.cliCommands || []).map((cmd) => {
                    const cb = el('button', { type: 'button', className: 'btn btn-sm', text: 'Copy', onClick: () => copyWithFeedback(cmd.command, cb) });
                    return [el('strong', { text: cmd.label }), el('code', { className: 'subtle', text: cmd.command }), cb];
                  }),
                ),
              ]),
            ],
          ),
        ]),
      );
    } else if (!isFp && uniqueCatalog.indexBenchmark) {
      const idx = uniqueCatalog.indexBenchmark;
      viewport.appendChild(
        el('section', { className: 'grid-2' }, [
          buildSectionPanel(
            'Blastdrum Index Live Benchmark Telemetry',
            `${idx.sourcePolicy} · Generated ${shortTime(idx.generatedAt)}`,
            pill(`${idx.totalWorkflowsScanned} workflows`, 'cyan'),
            [
              el('div', { className: 'grid-3', style: { marginBottom: '0.85rem' } }, [
                buildKpiCard('Workflows Audited', idx.totalWorkflowsScanned, 'kpi-cyan', `${idx.n8nWorkflowsScanned} n8n · ${idx.difyWorkflowsScanned} Dify · ${idx.totalReposScanned} repos`),
                buildKpiCard('Failed (Critical)', `${idx.failRatePct}%`, 'kpi-crimson', `${idx.failedCount} workflows · Trifecta ${idx.lethalTrifectaPct}%`),
                buildKpiCard('Passed / Review', `${idx.passRatePct}%`, 'kpi-emerald', `${idx.passedCount} pass · ${idx.manualReviewOnlyCount} manual (${idx.manualReviewRatePct}%)`),
              ]),
              buildTable(
                ['Risk Signal', 'Prevalence'],
                [
                  ['Lethal Trifecta (Untrusted -> LLM -> Sink)', pill(`${idx.lethalTrifectaPct}%`, 'crimson')],
                  ['Opaque Sink (Manual Review Required)', pill(`${idx.opaqueSinkPct}%`, 'amber')],
                  ['2-Turn AI Memory Sleeper', pill(`${idx.memorySleeperPct}%`, 'amber')],
                  ['Expression / Template Injection', pill(`${idx.expressionInjectionPct}%`, 'cyan')],
                  ['Synthetic Canary Leak Triggered', pill(`${idx.canaryLeakTriggeredPct}%`, 'crimson')],
                  ['Code Node AST Sink (JS/Python)', pill(`${idx.codeAstSinkPct}%`, 'violet')],
                ],
              ),
            ],
          ),
          buildSectionPanel(
            '6 Offline DAG Detection Engines & CLI Runbook',
            'Acorn JS + Python Code-node AST analysis + 2-turn mocked-tool simulator',
            pill('Offline DAG Taint', 'cyan'),
            [
              buildTable(
                ['Engine', 'Analysis Scope'],
                (uniqueCatalog.engines || []).map((e) => [el('strong', { className: 'mono', text: e.id }), el('span', { className: 'subtle', text: e.detail })]),
              ),
              el('div', { className: 'divider-top' }, [
                el('div', { className: 'kpi-label', style: { marginBottom: '0.5rem' }, text: 'Blastdrum CLI Quick Commands' }),
                buildTable(
                  ['Action', 'Command', 'Copy'],
                  (uniqueCatalog.cliCommands || []).map((cmd) => {
                    const cb = el('button', { type: 'button', className: 'btn btn-sm', text: 'Copy', onClick: () => copyWithFeedback(cmd.command, cb) });
                    return [el('strong', { text: cmd.label }), el('code', { className: 'subtle', text: cmd.command }), cb];
                  }),
                ),
              ]),
            ],
          ),
        ]),
      );
    }

    // Checklist + Milestones & Quick Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const detMilestones = [
      {
        title: `${title} CLI & Action Live`,
        reached: launchTotal > 0 && launchDone === launchTotal,
        badge: launchDone === launchTotal ? 'READY' : `${launchDone}/${launchTotal}`,
        detail: `Standalone npx ${brand} & composite GitHub Action verified.`,
      },
      {
        title: 'First Paying Customer',
        reached: Number(k.activeAccounts || 0) >= 1,
        badge: Number(k.activeAccounts || 0) >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${k.activeAccounts || 0} active Pro ($49) / Team ($199) account(s).`,
      },
      {
        title: '$1k Monthly Recurring Revenue',
        reached: Number(k.mrrUsd || 0) >= 1000,
        badge: `${formatUsd(k.mrrUsd || 0)} / $1k`,
        detail: 'Target initial SaaS traction milestone for 48h probe feed.',
      },
      {
        title: 'Brand Isolation Verified',
        reached: true,
        badge: 'ENFORCED',
        detail: `Strict ${data.keyPrefix} prefix isolation enforced on every API route.`,
      },
    ];

    const detLinks = [
      { label: `${title} Marketing Site`, href: data.publicUrl },
      { label: 'API Health Check', href: `${data.apiUrl}/health` },
      { label: 'Polar Dashboard', href: 'https://polar.sh/dashboard/the-peripety-company-llc' },
      { label: 'Cloudflare Workers', href: 'https://dash.cloudflare.com' },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          `${title} Founder Execution Checklist`,
          'Persisted live in Cloudflare D1 (perseus_checklists)',
          checklist,
          (id, done) =>
            apiFetch(`/api/apps/${brand}/checklist/toggle`, {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          `${title} Growth Milestones & Links`,
          'Brand-isolated launch & revenue readiness',
          pill(isFp ? 'CI/CD Detonation' : 'Workflow DAG Detonation', accentTone),
          detMilestones,
          detLinks,
        ),
      ]),
    );

    const detExplainer = EXPLAINER_CONFIG[brand];
    if (detExplainer) {
      viewport.appendChild(
        buildExplainerCinemaPanel(brand, detExplainer.title, detExplainer.tagline),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Unified Audit Modal & Bootstrapping
  // -------------------------------------------------------------------------

  async function openAuditModal() {
    const modal = document.getElementById('audit-modal');
    const tbody = document.getElementById('audit-modal-tbody');
    modal.classList.remove('hidden');
    clearEl(tbody);
    tbody.appendChild(el('tr', null, el('td', { colspan: 6, className: 'subtle', text: 'Loading audit log...' })));
    try {
      const res = await apiFetch('/api/audit');
      clearEl(tbody);
      const logs = res.logs || [];
      if (logs.length === 0) {
        tbody.appendChild(el('tr', null, el('td', { colspan: 6, className: 'subtle', text: 'No audit events recorded yet.' })));
        return;
      }
      for (const row of logs) {
        tbody.appendChild(
          el('tr', null, [
            el('td', { className: 'mono', text: `#${row.seq}` }),
            el('td', null, pill(row.app_id, 'cyan')),
            el('td', { className: 'mono', text: row.action }),
            el('td', { className: 'mono subtle', text: row.actor_id }),
            el('td', { className: 'mono subtle wrap-anywhere', text: row.details_json }),
            el('td', { className: 'mono subtle', text: shortTime(row.created_at) }),
          ]),
        );
      }
    } catch (err) {
      clearEl(tbody);
      tbody.appendChild(el('tr', null, el('td', { colspan: 6, className: 'subtle', text: `Error: ${err.message}` })));
    }
  }

  async function enterAuthenticatedConsole(sessionInfo) {
    state.session = sessionInfo;
    document.getElementById('auth-gate').classList.add('hidden');
    document.getElementById('command-app').classList.remove('hidden');
    document.getElementById('session-badge').textContent = `Session ${sessionInfo.sessionPrefix} · exp ${shortTime(sessionInfo.expiresAt)}`;
    setGateBanner('', false);
    setGlobalBanner('', false);

    updateTabSelectionUi(state.activeTab);
    await Promise.all([refreshPortfolio(), loadAndRenderActiveTab(true)]);
  }

  async function bootstrap() {
    initTooltipEngine();
    wireStaticShellTooltips();

    // Wire login form
    document.getElementById('login-form').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      const btn = document.getElementById('login-submit-btn');
      const tokenInput = document.getElementById('master-token-input');
      const token = tokenInput.value.trim();
      if (!token) {
        setGateBanner('Please enter your PERSEUS_ADMIN_TOKEN.', true);
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Authenticating...';
      setGateBanner('', false);
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        sessionStorage.setItem(STORAGE_TOKEN, res.token);
        tokenInput.value = '';
        await enterAuthenticatedConsole({
          sessionPrefix: res.sessionPrefix,
          expiresAt: res.expiresAt,
        });
      } catch (err) {
        setGateBanner(err.message || 'Authentication failed.', true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Unlock Perseus Command Platform';
      }
    });

    // Wire tabs
    document.getElementById('app-tablist').addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-tab]') : null;
      if (!btn) return;
      selectTab(btn.getAttribute('data-tab'), false);
    });

    window.addEventListener('hashchange', function () {
      if (!state.session) return;
      const next = resolveInitialTab();
      if (next !== state.activeTab) selectTab(next, false);
    });

    // Wire header controls
    document.getElementById('refresh-all-btn').addEventListener('click', async function () {
      showToast('Refreshing live telemetry across active Path A apps...', false);
      await Promise.all([refreshPortfolio(), loadAndRenderActiveTab(true, { preserveScroll: true })]);
      showToast('Telemetry refreshed.', false);
    });

    document.getElementById('open-audit-btn').addEventListener('click', openAuditModal);
    document.getElementById('close-audit-btn').addEventListener('click', function () {
      document.getElementById('audit-modal').classList.add('hidden');
    });
    document.getElementById('audit-modal').addEventListener('click', function (ev) {
      if (ev.target === ev.currentTarget) {
        document.getElementById('audit-modal').classList.add('hidden');
      }
    });

    document.getElementById('logout-btn').addEventListener('click', async function () {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
      } catch {}
      lockConsole('Signed out and revoked server-side D1 session.', false);
    });

    document.getElementById('revoke-all-btn').addEventListener('click', async function () {
      try {
        await apiFetch('/api/auth/revoke-all', { method: 'POST', body: '{}' });
      } catch {}
      lockConsole('Revoked ALL active Perseus operator sessions in D1.', false);
    });

    // Attempt session resume if sessionStorage holds an active token
    if (getSessionToken()) {
      try {
        const info = await apiFetch('/api/auth/session');
        if (info && info.authenticated) {
          await enterAuthenticatedConsole(info);
          return;
        }
      } catch {}
      lockConsole('', false);
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
