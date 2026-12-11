/** Client kontrol server training (komunikasi dengan layanan kopkar-training-ctl di host VPS). */
export type StatusTraining =
    | { tersedia: false }
    | { tersedia: true; aktif: boolean; error?: string }

function configCtl() {
    const url = process.env.TRAINING_CTL_URL?.trim().replace(/\/+$/, "") || ""
    const token = process.env.TRAINING_CTL_TOKEN?.trim() || ""
    if (!url || !token) return null
    return { url, token }
}

async function panggilCtl(path: "/status" | "/start" | "/stop", method: "GET" | "POST") {
    const cfg = configCtl()
    if (!cfg) return { ok: false as const, error: "Kontrol server training tidak dikonfigurasi" }
    const res = await fetch(`${cfg.url}${path}`, {
        method,
        headers: { Authorization: `Bearer ${cfg.token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(method === "GET" ? 5000 : 120000),
    })
    const data = (await res.json().catch(() => null)) as { ok?: boolean; aktif?: boolean; error?: string } | null
    if (!res.ok || !data?.ok) {
        return { ok: false as const, error: data?.error || `HTTP ${res.status}` }
    }
    return { ok: true as const, aktif: Boolean(data.aktif) }
}

export async function statusTraining(): Promise<StatusTraining> {
    if (!configCtl()) return { tersedia: false }
    try {
        const r = await panggilCtl("/status", "GET")
        return r.ok ? { tersedia: true, aktif: r.aktif } : { tersedia: true, aktif: false, error: r.error }
    } catch (e) {
        return { tersedia: true, aktif: false, error: e instanceof Error ? e.message : "Gagal menghubungi layanan kontrol" }
    }
}

export async function ubahStatusTraining(nyalakan: boolean) {
    return panggilCtl(nyalakan ? "/start" : "/stop", "POST")
}
