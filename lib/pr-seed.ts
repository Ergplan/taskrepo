import type { Block, Issuer } from './proposals';
import { JW_LOGO_2 } from './pr-logo';

// The starting letterheads and scope blocks. Admins change all of it in the app; this is only what a new app begins with.
// Fees are filled only where the team has priced the same work before (the Ralson proposal, the Hardoi O&M offer);
// a rate of 0 shows "Set a fee" in the editor so nobody sends a proposal with a made-up price.

export const AREAS = ['Open access & IEX trading', 'Solar & BESS', 'Energy audit & heat', 'Advisory & ESG', 'Retainers'] as const;

const standardTerms = [
  { title: 'Decisions', text: 'the final choice of vendor and the decision to sign any agreement rest with {client}.' },
  { title: 'Warranty', text: 'on supplied equipment: 12 months from commissioning or 18 months from supply, whichever is earlier.' },
  { title: 'Confidentiality', text: 'all information shared by {client} is kept confidential and used only for this work.' },
  { title: 'Liability', text: 'limited to the fee paid under this proposal. Disputes are subject to arbitration under the laws of India, with seat at Delhi.' },
];

const references = [
  { category: 'Industrial consumers', orgs: "Haldiram's, Bikaji, Wonder Cement, Chettinad Cement, Star Cement, SAEL, Bharatiyam and Dalmia Bharat Cement" },
  { category: 'Regulators', orgs: 'Central Electricity Regulatory Commission (CERC) and Central Electricity Authority (CEA)' },
  { category: 'DISCOMs and transmission utilities', orgs: 'UPPCL, UPPTCL and RVPN' },
  { category: 'Financial institutions', orgs: 'Power Finance Corporation (PFC) and REC Ltd.' },
];

export const seedIssuers: Issuer[] = [
  {
    id: 'joulewise',
    short: 'JouleWise',
    legal: 'JouleWise Advisory Services Pvt. Ltd.',
    tagline: 'Energy management · Green power · ergOS',
    address: 'Unit C-902, 9th Floor, Tower C, ATS Bouquet, Sector 132, Noida, Uttar Pradesh 201304',
    web: 'joulewise.tech',
    email: 'sales@joulewise.com',
    accent: '178A52',
    logo: JW_LOGO_2,
    refPrefix: 'JW',
    signatories: [
      { role: 'Power · Electricity', name: 'Praveen Sharma', phone: '+91 92143 37500', email: 'praveen.sharma@joulewise.com' },
      { role: 'Power · Trading', name: 'Rachit Agarwal', phone: '+91 98108 97810', email: 'rachit@joulewise.com' },
    ],
    why: [
      { title: 'One partner from analysis to results', text: 'the team that prepares the analysis carries it through tendering, agreements, approvals and operation, so the savings shown at the start are protected in the contracts.' },
      { title: 'Standard terms for the group', text: 'one RfP and one set of terms for all units — better pricing and easier management.' },
      { title: 'Ready for operations', text: 'ergOS tracks 15-minute consumption, generation, banking and savings, so every number in the monthly report has a meter behind it.' },
    ],
    terms: standardTerms,
    references,
    referencesNote: 'The relationships listed span advisory, engineering, regulatory and lender-side mandates of the JouleWise team. Copies of purchase orders (without price) and reference contact details will be shared on request.',
  },
  {
    id: 'aayuda',
    short: 'Aayuda Energy',
    legal: 'Aayuda Energy Ventures LLP',
    tagline: 'Source of all Energy',
    address: '',
    web: 'aayuda.energy',
    email: 'venture@aayuda.energy',
    accent: 'B8860B',
    logo: '',
    refPrefix: 'AEV',
    signatories: [],
    why: [
      { title: 'One accountable team', text: 'a single team plans, executes and runs the work, with one point of contact for {client}.' },
      { title: 'Field experience', text: 'the team operates solar, storage and utility connections for industrial clients today, so the scope reflects how sites actually run.' },
    ],
    terms: standardTerms,
    references,
    referencesNote: 'Reference contact details will be shared on request.',
  },
];

type B = Omit<Block, 'id' | 'sort'>;
const fixed = (description: string, basis: string, qty: number, rate: number) => ({ kind: 'fixed' as const, description, basis, qty, rate, rateText: '', amountText: '' });
const free = (description: string) => ({ kind: 'free' as const, description, basis: 'Free of cost', qty: 0, rate: 0, rateText: '', amountText: '' });
const variable = (description: string, basis: string, rateText: string, amountText: string) => ({ kind: 'variable' as const, description, basis, qty: 0, rate: 0, rateText, amountText });

const blocks: B[] = [
  // Open access & IEX trading
  {
    area: AREAS[0], title: 'PPA due diligence', timing: 'Days 1–7',
    does: [
      'Review of existing PPAs, term sheets and developer offers; tariff and landed cost checked against the savings analysis.',
      'Risk-allocation matrix: generation shortfall, change in law, force majeure, payment security, exit; group captive compliance check (26% equity, 51% consumption).',
    ],
    receives: 'Due diligence note and risk matrix on the offers in hand.',
    fees: [free('PPA due diligence and risk assessment')],
    payment: [], included: ['Review of PPAs, offers and term sheets'], actuals: [],
    clientGives: ['existing PPAs, offers and term sheets'],
  },
  {
    area: AREAS[0], title: 'RE100 roadmap', timing: 'Weeks 2–6',
    does: [
      '**Data and baseline.** 12 months of DISCOM bills and 15-minute load data for every unit; contract demand, ToD slot-wise consumption, power factor and existing rooftop generation.',
      '**Load profile analysis.** 96-block demand profile for each unit, by season and shift pattern, matched against solar, wind and hybrid generation profiles.',
      '**RE capacity and mix.** Sizing of solar, wind, hybrid and storage for each state to maximise savings and RE share within the banking and settlement rules.',
      '**Regulatory and tariff mapping.** State green energy open access rules: banking quantum and charges, cross subsidy and additional surcharge, wheeling and transmission charges, losses, ToD, and the exemptions available to group captive.',
      '**Structure options.** Group captive (26% equity, 51% consumption) compared with third-party open access and green tariff: equity needed, SPV structure, risks.',
      '**Financial model.** Landed cost per kWh, annual savings, equity and payback for each unit and state, with sensitivity to tariff and generation.',
      '**RE100 roadmap.** Year-wise capacity additions to reach RE100, including the role of IEX trading, banking and storage; presented to management.',
    ],
    receives: 'RE100 roadmap report and financial model for each state, with the capacity and structure to tender.',
    fees: [fixed('RE100 roadmap and financial model', 'Per state', 1, 0)],
    payment: ['With purchase order / on submission of the RE100 roadmap: 50% / 50%'],
    included: ['Regulatory work and the financial model for each state'], actuals: [],
    clientGives: ['12 months of bills and 15-minute load data', 'site details'],
  },
  {
    area: AREAS[0], title: 'RfP, vendors and agreements', timing: 'Weeks 6–18',
    does: [
      "**Standard RfP.** One RfP with common terms for all units: capacity, delivery point, tariff structure and escalation, deemed generation, performance guarantees, payment security; aligned with each state's regulations.",
      '**Vendor shortlist.** Developers with group captive experience identified and pre-qualified on technical and financial criteria.',
      '**Bid process.** RfP issued, pre-bid meeting held, clarifications answered, bids received.',
      '**Bid comparison.** Bids normalised and scored on a weighted techno-commercial scorecard: tariff and landed cost, generation guarantee, equity terms, track record, financial strength, timeline.',
      '**Negotiation.** Reverse auction and term-sheet discussions; final term sheet with the recommended vendor.',
      '**PPA.** Standard Power Purchase Agreement prepared and legally vetted: tariff, term, deemed generation, change in law, force majeure, termination and exit, payment security, metering and settlement.',
      '**SHA.** Shareholding Agreement for the group captive SPV prepared and legally vetted: 26% equity, capital contribution, transfer and exit, buy-back, rights, compliance with the captive rules.',
      '**Award.** Letter of award, signing support and tracking of conditions precedent.',
    ],
    receives: 'Bid comparison and negotiation report; signed-ready PPA and SHA; recommended vendor.',
    fees: [fixed('RfP, vendor selection, PPA / SHA with legal vetting', 'Per state', 1, 0)],
    payment: ['On submission of the bid comparison and negotiation report: 50%', 'On signing of the PPA and SHA: 50%'],
    included: ['Standard RfP, bid comparison, reverse auction and negotiation', 'PPA and SHA drafting with legal vetting'],
    actuals: ['Equity in the group captive company (26%)', 'Stamp duty on agreements', 'Third-party legal opinion, if asked for'],
    clientGives: [],
  },
  {
    area: AREAS[0], title: 'Open access approvals to power flow', timing: 'With RE plant construction',
    does: [
      'Open access filing and follow-up for NOC and approvals from DISCOM, STU and SLDC; SLDC data integration.',
      'Coordination with the RE developer until power flows.',
    ],
    receives: 'Open access NOC for each unit; RE power flowing.',
    fees: [fixed('Open access implementation up to power flow', 'Per state', 1, 0)],
    payment: ['On receipt of open access NOC: 100%'],
    included: ['Open access filings and follow-up'],
    actuals: ['Liaison costs and statutory fees of the DISCOM, STU and SLDC', 'Open access charges and the cost of RE power'],
    clientGives: ['documents for applications'],
  },
  {
    area: AREAS[0], title: 'ABT metering and data loggers', timing: 'Weeks 2–10',
    does: [
      'ABT metering with DCU supplied, installed and tested at each unit, including CT/PT validation, for the open access NOC.',
      'Data loggers installed for real-time monitoring.',
    ],
    receives: 'Metered 15-minute data from every unit.',
    fees: [
      fixed('ABT metering system with DCU — supply, installation and testing (estimate; final price on site survey)', 'Per site', 1, 2500000),
      fixed('Data logger for real-time monitoring — supply and installation', 'Per unit', 1, 30000),
    ],
    payment: ['ABT metering: with PO / on delivery / on commissioning: 50% / 40% / 10%', 'Data loggers: on installation: 100%'],
    included: ['ABT meters with DCU and data loggers'], actuals: [],
    clientGives: ['site access and shutdowns for installation'],
  },
  {
    area: AREAS[0], title: 'ergOS energy monitoring', timing: 'From power flow',
    does: [
      'Customised group dashboard: 15-minute consumption, RE generation, DISCOM drawal, banking and settlement for each unit.',
      'Monthly verification of DISCOM and RE developer bills; management report of landed cost, RE share and savings.',
    ],
    receives: 'One screen for the group; a monthly savings report with a meter behind every number.',
    fees: [fixed('Customised ergOS dashboard for the whole group', 'Lump sum', 1, 500000)],
    payment: ['Dashboard: on go-live: 100%'],
    included: ['ergOS dashboard and monthly savings reports'], actuals: [],
    clientGives: [],
  },
  {
    area: AREAS[0], title: 'IEX approvals', timing: 'Weeks 1–8',
    does: [
      'Open access approval for exchange trading on NOAR, with NOC from the DISCOM, STU and SLDC.',
      'Exchange registration through a trader member for each unit.',
    ],
    receives: 'Each unit approved and registered to buy on the exchange.',
    fees: [fixed('Application and approvals for IEX trading — NOAR open access, NOC from DISCOM / STU / SLDC, exchange registration', 'Per factory', 1, 100000)],
    payment: ['IEX application fee: on filing: 100%'],
    included: ['IEX approvals'], actuals: ['SLDC fees and charges, if any', 'NOAR fees'],
    clientGives: ['a coordinator at each unit'],
  },
  {
    area: AREAS[0], title: 'Algo trading on IEX', timing: 'From the first trade, every day',
    does: [
      "**Algo trading, every day.** ergOS forecasts each unit's demand for 96 time blocks, bids in the Day Ahead, Real Time and Green Day Ahead markets, and buys only in blocks where the landed exchange price is below the DISCOM tariff for that slot.",
      '**Settlement and proof.** Control deviation (DSM), reconcile the DISCOM, SLDC and exchange bills every month, and report the savings unit by unit.',
      '**Payment for traded power.** The traded value of electricity for each month is paid in advance on the estimated units and price, and reconciled with the actual exchange settlement the following month.',
    ],
    receives: 'Power bought below the DISCOM slot tariff; a monthly savings report per unit.',
    fees: [variable('Algo trading through ergOS — 96-block forecasting, automated bidding, DSM control, reconciliation and monthly savings report', 'Share of savings', '35% · 25% · 15%', 'As per savings')],
    payment: ['Algo trading fee: monthly, on reconciled savings', 'Traded value of electricity: monthly in advance, reconciled with the exchange settlement the following month'],
    included: ['Daily algo trading and reconciliation'], actuals: ['Exchange power — traded value paid monthly in advance'],
    clientGives: ['the traded value of electricity each month in advance'],
  },
  // Solar & BESS
  {
    area: AREAS[1], title: 'Solar feasibility and sizing', timing: 'Weeks 1–4',
    does: [
      '**Site study.** Roof or land survey, shadow analysis, structure and evacuation check.',
      '**Yield and sizing.** Generation estimate from site weather data; capacity sized to consumption, net metering or open access rules.',
      '**Financial model.** Capex or RESCO tariff, savings, payback and IRR, with sensitivity.',
    ],
    receives: 'Feasibility report with the recommended capacity, yield and financial case.',
    fees: [fixed('Solar feasibility, sizing and financial model', 'Per site', 1, 0)],
    payment: ['With purchase order / on submission of the report: 50% / 50%'],
    included: ['Site survey and feasibility report'], actuals: ['Structural certification, if needed'],
    clientGives: ['12 months of bills', 'site drawings and access'],
  },
  {
    area: AREAS[1], title: 'BESS sizing and case', timing: 'Weeks 1–4',
    does: [
      '**Load study.** 15-minute load profile, critical loads, outages and DG running hours.',
      '**Use cases.** Backup in place of DG, peak shaving, ToD arbitrage and solar shifting compared on cost.',
      '**Sizing.** LFP battery and hybrid inverter sized for each use case; DG vs BESS comparison over the life of the system.',
    ],
    receives: 'BESS sizing report with the recommended system and its cost case against DG.',
    fees: [fixed('BESS load study, sizing and techno-commercial case', 'Per site', 1, 0)],
    payment: ['With purchase order / on submission of the report: 50% / 50%'],
    included: ['Load study and sizing report'], actuals: [],
    clientGives: ['load data, DG logs and single-line diagram'],
  },
  {
    area: AREAS[1], title: 'EPC tender and vendor selection', timing: 'Weeks 4–10',
    does: [
      'Technical specification and RfP for solar or BESS EPC.',
      'Bids compared on a techno-commercial scorecard; negotiation and recommended vendor.',
      'Contract terms reviewed: performance guarantees, warranties, liquidated damages, payment milestones.',
    ],
    receives: 'Bid comparison report, negotiated price and a recommended EPC vendor.',
    fees: [fixed('EPC specification, tender and vendor selection', 'Per project', 1, 0)],
    payment: ['On issue of the RfP / on award: 50% / 50%'],
    included: ['RfP, bid comparison and negotiation'], actuals: [],
    clientGives: [],
  },
  {
    area: AREAS[1], title: 'Solar plant O&M', timing: 'Yearly, from handover',
    does: [
      '**Team on site.** Engineer, cleaners and security as agreed, with cleaning equipment.',
      '**Cleaning and preventive maintenance.** Module cleaning cycles, inverter and string checks, thermography, vegetation control.',
      '**Monitoring, forecasting and scheduling.** Generation monitoring with software, weather package, day-ahead forecasting and scheduling to the SLDC.',
      '**Reporting.** Daily generation log and a monthly performance report.',
    ],
    receives: 'A plant kept clean and available, with monthly performance reports.',
    fees: [fixed('Operation and maintenance of the solar plant', 'Per MW DC per year', 1, 450000)],
    payment: ['O&M fee: quarterly in advance'],
    included: ['O&M team, cleaning equipment and consumables', 'Forecasting and scheduling software'],
    actuals: ['Spare parts and replacement of equipment', 'Insurance of the plant'],
    clientGives: ['water and power for cleaning', 'site access'],
  },
  {
    area: AREAS[1], title: 'Rooftop solar AMC', timing: 'Yearly',
    does: [
      'Scheduled module cleaning by a trained team with equipment.',
      'Visual inspection of modules, inverters and cabling; generation monitoring and a monthly report.',
    ],
    receives: 'Clean rooftop plants and a monthly generation report.',
    fees: [fixed('Rooftop solar O&M and cleaning', 'Per month', 12, 0)],
    payment: ['AMC fee: monthly in advance'],
    included: ['Cleaning consumables'], actuals: ['Spare parts and troubleshooting'],
    clientGives: ['water and roof access'],
  },
  {
    area: AREAS[1], title: 'UPS battery to LFP study', timing: 'Weeks 1–4',
    does: [
      'UPS inventory and battery health review across the plants.',
      'Lead-acid to LFP replacement sized for each UPS; life-cycle cost compared.',
    ],
    receives: 'Plant-wise LFP replacement plan with cost and payback.',
    fees: [fixed('UPS lead-acid to LFP replacement study', 'Per factory', 1, 0)],
    payment: ['On submission of the report: 100%'],
    included: ['UPS data review and sizing'], actuals: [],
    clientGives: ['UPS ratings and battery details'],
  },
  // Energy audit & heat
  {
    area: AREAS[2], title: 'Detailed energy audit', timing: 'Weeks 1–6',
    does: [
      '**Data and walk-through.** Bills, production data and a walk-through of every major system.',
      '**Measurements.** Logging of electrical parameters, compressed air, pumps, fans, chillers, boilers and thermic fluid heaters.',
      '**Findings.** Energy balance, specific energy consumption and savings measures with cost and payback.',
    ],
    receives: 'Energy audit report with prioritised savings measures.',
    fees: [fixed('Detailed energy audit', 'Per plant', 1, 0)],
    payment: ['With purchase order / on submission of the report: 50% / 50%'],
    included: ['Measuring instruments and analysis'], actuals: ['Travel and stay outside the NCR'],
    clientGives: ['production and utility data', 'a plant coordinator during measurements'],
  },
  {
    area: AREAS[2], title: 'Thermic fluid heater electrification', timing: 'Weeks 1–6',
    does: [
      'Heat demand of the fryers or process measured: temperature, flow and duty cycle.',
      'Options compared: PNG, biomass, electric heater and heat pump with electric top-up; cost per unit of heat and emissions.',
      'Recommended system with sizing, layout and capex.',
    ],
    receives: 'Electrification study with the recommended heating system and its cost case.',
    fees: [fixed('Thermic fluid heater electrification study', 'Per line', 1, 0)],
    payment: ['On submission of the study: 100%'],
    included: ['Measurements and the study report'], actuals: [],
    clientGives: ['fuel bills and process data'],
  },
  {
    area: AREAS[2], title: 'Heat pump feasibility', timing: 'Weeks 1–4',
    does: [
      'Hot water and low-temperature heat uses mapped; waste heat sources identified.',
      'Heat pump sized with COP at site conditions; savings against the present fuel.',
    ],
    receives: 'Heat pump feasibility report with sizing, savings and payback.',
    fees: [fixed('Heat pump feasibility study', 'Per site', 1, 0)],
    payment: ['On submission of the report: 100%'],
    included: ['Feasibility report'], actuals: [],
    clientGives: ['process temperature and fuel data'],
  },
  {
    area: AREAS[2], title: 'Heat as a Service', timing: 'From commissioning',
    does: [
      'Heat pump or electric heating system financed, installed and operated by us.',
      'Heat delivered and metered; billed per unit of heat at a price below the present fuel cost.',
    ],
    receives: 'Process heat at a lower cost, with no capex.',
    fees: [variable('Heat supplied as a service', 'Per unit of heat', 'As per term sheet', 'As per metered heat')],
    payment: ['Heat charges: monthly, on metered heat'],
    included: ['Equipment, operation and maintenance'], actuals: ['Electricity for the heating system'],
    clientGives: ['space and utilities for the equipment'],
  },
  {
    area: AREAS[2], title: 'Bill and tariff optimisation', timing: 'Weeks 1–3',
    does: [
      '12 months of bills checked for errors, penalties and wrong categories.',
      'Contract demand, ToD shifting and power factor improvements worked out with savings.',
    ],
    receives: 'Bill audit note with refunds to claim and tariff changes to make.',
    fees: [fixed('Electricity bill audit and tariff optimisation', 'Per connection', 1, 0)],
    payment: ['On submission of the note: 100%'],
    included: ['Bill audit and tariff note'], actuals: [],
    clientGives: ['12 months of bills'],
  },
  // Advisory & ESG
  {
    area: AREAS[3], title: 'HT / EHV power connection', timing: 'As per utility process',
    does: [
      'Load application and connection feasibility at the nearest substation.',
      'Documents, estimates and follow-up with the DISCOM or transmission utility until the connection is energised.',
    ],
    receives: 'The power connection, sanctioned and energised.',
    fees: [fixed('Power connection advisory and liaison', 'Per connection', 1, 0)],
    payment: ['With purchase order / on sanction / on energisation: 40% / 40% / 20%'],
    included: ['Applications and follow-up'],
    actuals: ['Utility estimates, security deposit and statutory charges', 'Line and bay works by the utility or its contractor'],
    clientGives: ['land and ownership documents', 'load details'],
  },
  {
    area: AREAS[3], title: 'Land allotment advisory', timing: 'As per authority process',
    does: [
      'Plot options with the industrial authority; eligibility and incentives under the state policy.',
      'Application, presentation and follow-up until allotment.',
    ],
    receives: 'Allotment of the plot that fits the project.',
    fees: [fixed('Land allotment advisory', 'Per application', 1, 0)],
    payment: ['On filing / on allotment: 50% / 50%'],
    included: ['Application and follow-up'], actuals: ['Authority fees and land cost'],
    clientGives: ['company documents and project details'],
  },
  {
    area: AREAS[3], title: 'Regulatory advisory', timing: 'As per commission',
    does: [
      'Review of the relevant orders and regulations of the state commission, CERC and APTEL.',
      'Petitions, objections or replies drafted and followed through hearings.',
    ],
    receives: 'Filed petitions or replies, and a note on each order that affects the client.',
    fees: [fixed('Regulatory advisory and filings', 'Per matter', 1, 0)],
    payment: ['On filing / on order: 50% / 50%'],
    included: ['Drafting and follow-up'], actuals: ['Commission filing fees', 'Senior counsel, if engaged'],
    clientGives: [],
  },
  {
    area: AREAS[3], title: 'esgOS BRSR reporting', timing: 'Yearly',
    does: [
      'Energy, water, waste and emissions data collected on esgOS from bills and site records.',
      'BRSR and BRSR Core disclosures prepared, with evidence ready for assurance.',
    ],
    receives: 'BRSR report and the data behind every disclosure.',
    fees: [fixed('esgOS BRSR reporting', 'Per year', 1, 0)],
    payment: ['With purchase order / on submission of the report: 50% / 50%'],
    included: ['esgOS access for the reporting year'], actuals: ['Third-party assurance'],
    clientGives: ['site records and a coordinator for ESG data'],
  },
  {
    area: AREAS[3], title: 'Decarbonisation roadmap', timing: 'Weeks 2–8',
    does: [
      'Scope 1 and 2 emissions baseline from fuel and electricity data.',
      'Measures compared: green power, heat pumps, electrification, efficiency; cost per tonne avoided.',
      'Year-wise roadmap to the target, presented to management.',
    ],
    receives: 'Emissions baseline and a costed decarbonisation roadmap.',
    fees: [fixed('Emissions baseline and decarbonisation roadmap', 'Lump sum', 1, 0)],
    payment: ['With purchase order / on submission of the roadmap: 50% / 50%'],
    included: ['Baseline and roadmap'], actuals: [],
    clientGives: ['fuel and electricity data for the last year'],
  },
];

// Retainers: a fee per month for a defined list of activities. Starter wording; the monthly amounts are left empty for
// an admin to set as the standard fee. Added to a library that already exists as the pack 'retainers-1'.
export const retainerBlocks: B[] = [
  {
    area: AREAS[4], title: 'Energy advisory retainer', timing: '12 months, renewable',
    does: [
      '**Bills and tariff, every month.** Check each electricity bill against the tariff order and the open access accounts; point out errors, penalties and avoidable charges.',
      '**Regulatory watch.** Track orders of the state commission, CERC and APTEL that affect {client}, with a short note on what each one means and what to do.',
      '**Advice on call.** Answer day-to-day questions on tariff, open access, banking, captive rules and contract demand.',
      '**Monthly review.** One review call each month with a written summary of savings found, actions agreed and actions open.',
    ],
    receives: 'A monthly note covering the bill check, regulatory changes and open actions, and answers to queries during the month.',
    fees: [fixed('Energy advisory retainer', 'Per month', 12, 0)],
    payment: ['Retainer fee: monthly, in advance'],
    included: ['Monthly bill check', 'Regulatory notes', 'Advice on call', 'Monthly review call'],
    actuals: ['Travel outside the NCR', 'Statutory and filing fees'],
    clientGives: ['electricity bills and open access statements each month', 'one point of contact'],
  },
  {
    area: AREAS[4], title: 'Regulatory retainer', timing: '12 months, renewable',
    does: [
      '**Tracking.** Follow the tariff petitions, draft regulations and orders of the state commission, CERC and APTEL that affect {client}.',
      '**Impact notes.** A note on each relevant order or draft: what changes, the cost or saving, and the action recommended.',
      '**Comments and replies.** Draft comments on draft regulations and replies to notices, for filing by {client}.',
    ],
    receives: 'Impact notes as orders are issued, a monthly regulatory summary, and drafts of comments or replies when needed.',
    fees: [fixed('Regulatory retainer', 'Per month', 12, 0)],
    payment: ['Retainer fee: monthly, in advance'],
    included: ['Tracking and impact notes', 'Drafting of comments and replies'],
    actuals: ['Petitions and appearances before a commission or tribunal, quoted per matter', 'Commission filing fees'],
    clientGives: ['notices and letters received from the DISCOM, SLDC or commission'],
  },
  {
    area: AREAS[4], title: 'Energy management retainer', timing: '12 months, renewable',
    does: [
      '**Monitoring.** Watch load, power factor and demand at each unit through ergOS and flag anything unusual.',
      '**Monthly MIS.** A monthly report on consumption, cost per unit, demand and power factor, with the reasons for any change.',
      '**Actions.** Recommend steps on contract demand, time-of-day use and power factor, and follow them up with the plant team.',
    ],
    receives: 'A monthly MIS for each unit and a running list of actions with the saving expected from each.',
    fees: [fixed('Energy management retainer', 'Per month', 12, 0)],
    payment: ['Retainer fee: monthly, in advance'],
    included: ['ergOS monitoring', 'Monthly MIS', 'Follow-up of actions'],
    actuals: ['Meters and data loggers, if not already installed', 'Travel outside the NCR'],
    clientGives: ['access to meter data', 'a plant contact for each unit'],
  },
];
export const PACKS = { 'retainers-1': retainerBlocks };
export const seedBlocks = [...blocks, ...retainerBlocks];
