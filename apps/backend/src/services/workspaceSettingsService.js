const { serializeWorkspaceSetting } = require("../utils/serializers");

const WORKSPACE_SETTINGS_ID = "singleton";
const ADDRESS_SETTING_KEYS = new Set(["addressLine1", "addressLine2", "postalCode", "city", "country"]);
const SHARED_SETTING_KEYS = Object.keys({
  setupCompleted: true,
  companyName: true,
  companyAcronym: true,
  logoDataUrl: true,
  businessSector: true,
  vatRate: true,
  defaultCurrency: true,
  exchangeRateCdfPerUsd: true,
  phone: true,
  phone2: true,
  email: true,
  website: true,
  rccm: true,
  bankNumber1: true,
  bankNumber2: true,
  idNat: true,
  taxNumber: true,
  invoicePrefix: true,
  paymentTermsDays: true
});

const DEFAULT_WORKSPACE_SETTINGS = {
  setupCompleted: false,
  companyName: "Mon entreprise",
  companyAcronym: "",
  logoDataUrl: "",
  businessSector: "Imprimerie",
  vatRate: "20",
  defaultCurrency: "USD",
  exchangeRateCdfPerUsd: "2300",
  addressLine1: "",
  addressLine2: "",
  postalCode: "",
  city: "",
  country: "",
  phone: "",
  phone2: "",
  email: "",
  website: "",
  rccm: "",
  bankNumber1: "",
  bankNumber2: "",
  idNat: "",
  taxNumber: "",
  invoicePrefix: "FAC",
  paymentTermsDays: "30"
};

function normalizeWorkspaceSettings(data = {}) {
  return {
    setupCompleted: Boolean(data.setupCompleted ?? DEFAULT_WORKSPACE_SETTINGS.setupCompleted),
    companyName: String(data.companyName ?? DEFAULT_WORKSPACE_SETTINGS.companyName),
    companyAcronym: String(data.companyAcronym ?? DEFAULT_WORKSPACE_SETTINGS.companyAcronym).trim().toUpperCase(),
    logoDataUrl: String(data.logoDataUrl ?? DEFAULT_WORKSPACE_SETTINGS.logoDataUrl),
    businessSector: String(data.businessSector ?? DEFAULT_WORKSPACE_SETTINGS.businessSector),
    vatRate: String(data.vatRate ?? DEFAULT_WORKSPACE_SETTINGS.vatRate),
    defaultCurrency: ["CDF", "USD"].includes(String(data.defaultCurrency ?? "").toUpperCase()) ? String(data.defaultCurrency).toUpperCase() : DEFAULT_WORKSPACE_SETTINGS.defaultCurrency,
    exchangeRateCdfPerUsd: String(data.exchangeRateCdfPerUsd ?? DEFAULT_WORKSPACE_SETTINGS.exchangeRateCdfPerUsd),
    addressLine1: String(data.addressLine1 ?? DEFAULT_WORKSPACE_SETTINGS.addressLine1),
    addressLine2: String(data.addressLine2 ?? DEFAULT_WORKSPACE_SETTINGS.addressLine2),
    postalCode: String(data.postalCode ?? DEFAULT_WORKSPACE_SETTINGS.postalCode),
    city: String(data.city ?? DEFAULT_WORKSPACE_SETTINGS.city),
    country: String(data.country ?? DEFAULT_WORKSPACE_SETTINGS.country),
    phone: String(data.phone ?? DEFAULT_WORKSPACE_SETTINGS.phone),
    phone2: String(data.phone2 ?? DEFAULT_WORKSPACE_SETTINGS.phone2),
    email: String(data.email ?? DEFAULT_WORKSPACE_SETTINGS.email),
    website: String(data.website ?? DEFAULT_WORKSPACE_SETTINGS.website),
    rccm: String(data.rccm ?? DEFAULT_WORKSPACE_SETTINGS.rccm),
    bankNumber1: String(data.bankNumber1 ?? DEFAULT_WORKSPACE_SETTINGS.bankNumber1),
    bankNumber2: String(data.bankNumber2 ?? DEFAULT_WORKSPACE_SETTINGS.bankNumber2),
    idNat: String(data.idNat ?? DEFAULT_WORKSPACE_SETTINGS.idNat),
    taxNumber: String(data.taxNumber ?? DEFAULT_WORKSPACE_SETTINGS.taxNumber),
    invoicePrefix: String(data.invoicePrefix ?? DEFAULT_WORKSPACE_SETTINGS.invoicePrefix).toUpperCase(),
    paymentTermsDays: String(data.paymentTermsDays ?? DEFAULT_WORKSPACE_SETTINGS.paymentTermsDays)
  };
}

async function ensureWorkspaceSettings(prisma, workspaceId = "bureau_main") {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { organizationId: true }
  });
  const existing = await prisma.workspaceSetting.findFirst({
    where: { workspaceId }
  });

  const canonical = workspace
    ? await prisma.workspaceSetting.findFirst({
        where: { workspace: { organizationId: workspace.organizationId, isDefault: true } }
      })
    : null;

  if (existing) {
    return {
      settings: serializeWorkspaceSetting({ ...existing, ...(canonical ? pickSharedSettings(canonical) : {}) }),
      created: false
    };
  }

  const created = await prisma.workspaceSetting.create({
    data: {
      id: workspaceId === "bureau_main" ? WORKSPACE_SETTINGS_ID : `${workspaceId}_settings`,
      workspaceId,
      ...DEFAULT_WORKSPACE_SETTINGS,
      ...(canonical ? pickSharedSettings(canonical) : {}),
      setupCompleted: canonical?.setupCompleted ?? true
    }
  });

  return {
    settings: serializeWorkspaceSetting(created),
    created: true
  };
}

async function getWorkspaceSettings(prisma, workspaceId) {
  return ensureWorkspaceSettings(prisma, workspaceId);
}

async function updateWorkspaceSettings(prisma, workspaceId, data) {
  const normalized = normalizeWorkspaceSettings(data);
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { organizationId: true } });
  const existing = await prisma.workspaceSetting.findFirst({ where: { workspaceId } });
  const sharedData = pickSharedSettings(normalized);
  const addressData = Object.fromEntries(Object.entries(normalized).filter(([key]) => ADDRESS_SETTING_KEYS.has(key)));
  const settings = await prisma.$transaction(async (tx) => {
    const current = existing
      ? await tx.workspaceSetting.update({ where: { id: existing.id }, data: { ...sharedData, ...addressData } })
      : await tx.workspaceSetting.create({ data: { id: workspaceId === "bureau_main" ? WORKSPACE_SETTINGS_ID : `${workspaceId}_settings`, workspaceId, ...sharedData, ...addressData } });
    if (workspace?.organizationId) {
      const workspaceRows = await tx.workspace.findMany({ where: { organizationId: workspace.organizationId }, select: { id: true } });
      const otherWorkspaceIds = workspaceRows.map((row) => row.id).filter((id) => id !== workspaceId);
      if (otherWorkspaceIds.length) {
        await tx.workspaceSetting.updateMany({ where: { workspaceId: { in: otherWorkspaceIds } }, data: sharedData });
      }
    }
    return current;
  });

  return serializeWorkspaceSetting(settings);
}

function pickSharedSettings(settings) {
  return Object.fromEntries(SHARED_SETTING_KEYS.filter((key) => settings[key] !== undefined).map((key) => [key, settings[key]]));
}

module.exports = {
  DEFAULT_WORKSPACE_SETTINGS,
  ensureWorkspaceSettings,
  getWorkspaceSettings,
  normalizeWorkspaceSettings,
  updateWorkspaceSettings
};
