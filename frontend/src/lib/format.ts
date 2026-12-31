const rubFormatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 0,
});

const rubPreciseFormatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 2,
});

const intFormatter = new Intl.NumberFormat("ru-RU", {
  maximumFractionDigits: 0,
});

const decimalFormatter = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function formatRub(value: number | null | undefined, precise = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "0 ₽";
  }
  return precise ? rubPreciseFormatter.format(value) : rubFormatter.format(value);
}

export function formatCompactRub(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "0 ₽";
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(2).replace(".", ",")} млн ₽`;
  }
  if (abs >= 10_000) {
    return `${sign}${(abs / 1_000).toFixed(1).replace(".", ",")} тыс ₽`;
  }
  return formatRub(value);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "0,0%";
  }
  return `${value.toFixed(digits).replace(".", ",")}%`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "0";
  }
  return intFormatter.format(value);
}

export function formatDecimal(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "0,0";
  }
  return decimalFormatter.format(value);
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "short" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function marketplaceLabel(mp: string): string {
  if (mp === "wb") return "Wildberries";
  if (mp === "ozon") return "Ozon";
  return mp.toUpperCase();
}

export function roleLabel(role: string): string {
  if (role === "owner") return "Владелец";
  if (role === "manager") return "Менеджер";
  if (role === "analyst") return "Аналитик";
  return role;
}

export function planLabel(plan: string): string {
  if (plan === "free") return "Free";
  if (plan === "pro") return "Pro";
  if (plan === "agency") return "Agency";
  return plan;
}
