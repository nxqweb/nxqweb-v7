export type BusinessIndustryPreset = {
  key: string;
  heroEyebrow: (serviceArea: string) => string;
  heroHeadline: (businessName: string) => string;
  heroSubheadline: string;
  primaryCta: string;
  secondaryCta: string;
  trustHeading: string;
  trustPoints: string[];
  aboutBody: (businessName: string, serviceArea: string) => string;
  serviceDescriptions: Record<string, string>;
  seoKeywords: string[];
};

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const treeServicesPreset: BusinessIndustryPreset = {
  key: "tree_services_v1",
  heroEyebrow: (serviceArea) => serviceArea ? `Tree care serving ${serviceArea}` : "Tree care services",
  heroHeadline: (businessName) => `${businessName}. Safer properties. Clear next steps.`,
  heroSubheadline: "Tree removal, trimming, storm cleanup, and property care with a simple way to request an estimate.",
  primaryCta: "Request a Tree Service Estimate",
  secondaryCta: "Explore Tree Services",
  trustHeading: "A clearer path from tree concern to getting help",
  trustPoints: [
    "Easy estimate requests",
    "Mobile-first contact options",
    "Clear service-area guidance",
    "Urgent request routing",
  ],
  aboutBody: (businessName, serviceArea) => `${businessName} helps property owners understand their tree-service options${serviceArea ? ` across ${serviceArea}` : ""}. The website keeps services, coverage, and contact steps clear.`,
  serviceDescriptions: {
    "tree removal": "Removal options for unwanted, damaged, declining, or space-conflicting trees, with the final scope confirmed after the property is reviewed.",
    "tree trimming": "Tree trimming focused on clearance, shape, visibility, and property needs, with recommendations based on the specific tree and site.",
    "tree pruning": "Pruning options explained around tree condition, clearance, structure, and the goals confirmed during the estimate process.",
    "stump grinding": "Stump grinding options for reclaiming usable space and reducing above-ground stump obstructions after tree removal.",
    "emergency cleanup": "A direct request path for urgent storm debris and hazardous-tree concerns, without promising availability before the business confirms it.",
    "storm cleanup": "Storm-damage cleanup requests organized around the affected trees, access conditions, debris, and property priorities.",
    "hazardous tree assessment": "A request path for trees that appear damaged, unstable, leaning, or otherwise concerning, so the business can review it and confirm next steps.",
    "lot clearing": "Tree, brush, and vegetation clearing inquiries organized around property size, access, intended use, and requested scope.",
    "brush removal": "Brush and overgrowth removal options for cleaner access, usable space, and property-maintenance needs.",
    "commercial maintenance": "Recurring or project-based tree-service inquiries for commercial properties, associations, facilities, and managed sites.",
  },
  seoKeywords: ["tree service", "tree removal", "tree trimming", "stump grinding", "storm cleanup"],
};

// Other trades (added 2026-12-03, parked until the next guarded function deploy). Same voice and the same rules as the tree preset: describe what the website helps a visitor do, never claim
// licences, insurance, speed, price, guarantees, awards, years or availability (scripts/test-business-default-copy.mjs runs every preset through the grounding validator). A preset only
// fills copy for the business types it matches; every other business keeps the neutral default copy.
type TradeConfig = {
  key: string;
  trade: string;
  topic: string;
  subheadline: string;
  primaryCta: string;
  secondaryCta: string;
  trustHeading: string;
  urgentPoint: string;
  services: Record<string, string>;
  keywords: string[];
};

function tradePreset(config: TradeConfig): BusinessIndustryPreset {
  return {
    key: config.key,
    heroEyebrow: (serviceArea) => serviceArea ? `${config.trade} serving ${serviceArea}` : `${config.trade} services`,
    heroHeadline: (businessName) => `${businessName}. Clear ${config.topic} help. Clear next steps.`,
    heroSubheadline: config.subheadline,
    primaryCta: config.primaryCta,
    secondaryCta: config.secondaryCta,
    trustHeading: config.trustHeading,
    trustPoints: ["Easy service requests", "Mobile-first contact options", "Clear service-area guidance", config.urgentPoint],
    aboutBody: (businessName, serviceArea) => `${businessName} helps property owners understand their ${config.topic} options${serviceArea ? ` across ${serviceArea}` : ""}. The website keeps services, coverage, and contact steps clear.`,
    serviceDescriptions: config.services,
    seoKeywords: config.keywords,
  };
}

const plumbingPreset = tradePreset({
  key: "plumbing_services_v1", trade: "Plumbing", topic: "plumbing",
  subheadline: "Leak repair, drain cleaning, water heaters, and fixture installation with a simple way to request service.",
  primaryCta: "Request Plumbing Service", secondaryCta: "Explore Plumbing Services",
  trustHeading: "A clearer path from plumbing problem to getting help", urgentPoint: "Urgent request routing",
  services: {
    "leak repair": "A direct path to describe a leak or fixture problem, so the first message has the right details and the scope is confirmed after the problem is reviewed.",
    "drain cleaning": "Requests for slow or blocked drains, with space for where the problem is and what has already been tried.",
    "water heater": "Inquiries about water heater repair and replacement, organized around the type of heater and the property.",
    "fixture installation": "Requests for new or replacement fixtures, with room for what is being installed and where.",
    "pipe repair": "Repair inquiries for damaged or leaking pipes, with the final scope confirmed after the business reviews the details.",
    "sewer line": "A request path for sewer line concerns, so the business can review what is happening and confirm next steps.",
  },
  keywords: ["plumber", "plumbing", "drain cleaning", "water heater", "leak repair"],
});

const hvacPreset = tradePreset({
  key: "hvac_services_v1", trade: "Heating and cooling", topic: "heating and cooling",
  subheadline: "Heating and air-conditioning repair, maintenance, and installation inquiries with a simple way to request service.",
  primaryCta: "Request Heating or Cooling Service", secondaryCta: "Explore HVAC Services",
  trustHeading: "A clearer path from comfort problem to getting help", urgentPoint: "Urgent request routing",
  services: {
    "ac repair": "Requests for air-conditioning problems, with space for the symptoms and the type of system at the property.",
    "air conditioning": "Air-conditioning repair, service, and replacement inquiries organized around the system and the property.",
    "heating repair": "A request path for heating problems and seasonal service questions, with the scope confirmed after the details are reviewed.",
    "furnace": "Furnace repair and replacement inquiries, organized around the type of furnace and what the property needs.",
    "maintenance": "Maintenance and seasonal tune-up inquiries, with the visit details confirmed by the business.",
    "installation": "Inquiries for new heating or cooling equipment, with room for the property details and timing.",
  },
  keywords: ["hvac", "heating and cooling", "ac repair", "furnace repair", "air conditioning"],
});

const electricalPreset = tradePreset({
  key: "electrical_services_v1", trade: "Electrical", topic: "electrical",
  subheadline: "Electrical repair, lighting, panel, and installation inquiries with a simple way to request service.",
  primaryCta: "Request Electrical Service", secondaryCta: "Explore Electrical Services",
  trustHeading: "A clearer path from electrical concern to getting help", urgentPoint: "Urgent request routing",
  services: {
    "electrical repair": "A request path for outlets, switches, and circuits that are not working as expected, with the scope confirmed after the details are reviewed.",
    "lighting": "Inquiries for new or replacement lighting, with room for the rooms or areas involved.",
    "panel upgrade": "Panel and service-upgrade inquiries, organized around the property and what is being planned.",
    "outlet installation": "Requests for new or additional outlets, with space for where they are needed.",
    "ev charger": "Inquiries about installing a home charger, with the details confirmed by the business after review.",
    "wiring": "Wiring inquiries for repairs, additions, and updates, organized around the property and the requested work.",
  },
  keywords: ["electrician", "electrical repair", "panel upgrade", "lighting installation", "outlet installation"],
});

const cleaningPreset = tradePreset({
  key: "cleaning_services_v1", trade: "Cleaning", topic: "cleaning",
  subheadline: "Home and business cleaning inquiries with a simple way to describe the space and request a visit.",
  primaryCta: "Request a Cleaning Quote", secondaryCta: "Explore Cleaning Services",
  trustHeading: "A clearer path from cleaning need to getting help", urgentPoint: "Clear scheduling requests",
  services: {
    "house cleaning": "Home cleaning requests organized around the size of the space, the rooms involved, and how often the visit is needed.",
    "deep cleaning": "Deep-clean inquiries with room to describe the space and what needs the most attention.",
    "office cleaning": "Recurring or one-time cleaning inquiries for offices and commercial spaces.",
    "move out cleaning": "Move-in and move-out cleaning requests, with the dates and the property details confirmed by the business.",
    "window cleaning": "Window cleaning inquiries organized around the number of windows and access to them.",
    "recurring cleaning": "Requests for a regular cleaning schedule, with the details confirmed after the business reviews the space.",
  },
  keywords: ["cleaning service", "house cleaning", "deep cleaning", "office cleaning", "move out cleaning"],
});

const landscapingPreset = tradePreset({
  key: "landscaping_services_v1", trade: "Landscaping", topic: "landscaping",
  subheadline: "Lawn care, planting, and outdoor project inquiries with a simple way to describe the property and request a visit.",
  primaryCta: "Request a Landscaping Estimate", secondaryCta: "Explore Landscaping Services",
  trustHeading: "A clearer path from outdoor project to getting help", urgentPoint: "Clear scheduling requests",
  services: {
    "lawn care": "Lawn care requests organized around the size of the property and the kind of service needed.",
    "lawn mowing": "Mowing inquiries, with the schedule and property details confirmed by the business.",
    "garden design": "Garden and planting inquiries, with room to describe the space and the look the property owner has in mind.",
    "tree planting": "Requests for planting trees and shrubs, organized around the property and the plants being considered.",
    "irrigation": "Irrigation inquiries for new systems and repairs, with the scope confirmed after the property is reviewed.",
    "hardscape": "Patios, walkways, and other hardscape inquiries, organized around the space and the requested work.",
  },
  keywords: ["landscaping", "lawn care", "garden design", "lawn mowing", "hardscape"],
});

const roofingPreset = tradePreset({
  key: "roofing_services_v1", trade: "Roofing", topic: "roofing",
  subheadline: "Roof repair, replacement, and inspection inquiries with a simple way to request an estimate.",
  primaryCta: "Request a Roofing Estimate", secondaryCta: "Explore Roofing Services",
  trustHeading: "A clearer path from roof concern to getting help", urgentPoint: "Urgent request routing",
  services: {
    "roof repair": "A request path for leaks, missing shingles, and other roof concerns, with the scope confirmed after the details are reviewed.",
    "roof replacement": "Replacement inquiries organized around the property, the roof type, and the plans of the property owner.",
    "roof inspection": "Inspection requests, with room to describe what prompted the question and when the roof was last looked at.",
    "storm damage": "Storm-damage requests organized around what happened and what the property owner has noticed, without promising availability before the business confirms it.",
    "gutters": "Gutter repair and installation inquiries, organized around the property and the requested work.",
    "leak repair": "A direct request path for roof leaks, so the first message has the right details.",
  },
  keywords: ["roofing", "roof repair", "roof replacement", "roof inspection", "storm damage"],
});

export function getBusinessIndustryPreset(businessType: string): BusinessIndustryPreset | null {
  const normalized = normalize(businessType);
  // Tree care is checked first so a "tree and landscaping" business keeps the hand-written tree copy.
  if (/\b(tree|arbor|forestry)\b/.test(normalized)) return treeServicesPreset;
  if (/\b(roof|roofs|roofing|roofer|roofers)\b/.test(normalized)) return roofingPreset;
  if (/\b(plumb|plumber|plumbers|plumbing)\b/.test(normalized)) return plumbingPreset;
  if (/\b(hvac|heating|cooling|furnace|air conditioning)\b/.test(normalized)) return hvacPreset;
  if (/\b(electric|electrician|electricians|electrical)\b/.test(normalized)) return electricalPreset;
  if (/\b(landscape|landscaper|landscapers|landscaping|lawn|lawns)\b/.test(normalized)) return landscapingPreset;
  if (/\b(clean|cleaner|cleaners|cleaning|janitorial|maid)\b/.test(normalized)) return cleaningPreset;
  return null;
}

export function getPresetServiceDescription(preset: BusinessIndustryPreset | null, service: string) {
  if (!preset) return "";
  const normalizedService = normalize(service);
  const exact = preset.serviceDescriptions[normalizedService];
  if (exact) return exact;
  const partial = Object.entries(preset.serviceDescriptions).find(([key]) => normalizedService.includes(key) || key.includes(normalizedService));
  return partial?.[1] || "";
}
