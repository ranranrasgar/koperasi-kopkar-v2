"use client"

import { LogOut } from "lucide-react"
import { lepasPerangkat } from "@/lib/push-klien"
import { matikanPushKaryawanAction } from "../../aksi-push"

/** Keluar: lepas langganan push HP ini dulu (supaya akun lain di HP yang sama tidak menerima notifikasi akun ini), lalu POST /keluar. */
export function KeluarKaryawan() {
    return (
        <form action="/keluar" method="post" className="border-t border-garis" onSubmit={async (e) => {
            e.preventDefault()
            const f = e.currentTarget
            await lepasPerangkat(matikanPushKaryawanAction).catch(() => undefined)
            f.submit()
        }}>
            <button className="flex w-full items-center gap-3 px-5 py-4 text-left text-keluar hover:bg-garis/40">
                <LogOut size={20} strokeWidth={1.75} />
                <span className="flex-1 font-medium">Keluar</span>
            </button>
        </form>
    )
}
