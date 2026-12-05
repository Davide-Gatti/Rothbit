export type BalanceUpdate<T = bigint> = { status: 'ready'; value: T } | { status: 'error' }


// La prossima lettura parte solo dopo la precedente; il gate vale anche tra sessioni UI.
export function observeAutomaticBalance<T = bigint>(read: () => Promise<T>, publish: (update: BalanceUpdate<T>) => void,
    gate: { busy: boolean }, schedule = setTimeout, cancel = clearTimeout) {

    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let deadline: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
        if (stopped) return
        let delay = 15000
        if (!gate.busy) {
            gate.busy = true
            deadline = schedule(() => { if (!stopped) publish({ status: 'error' }) }, 15000)
            try {
                const value = await read()
                if (!stopped) publish({ status: 'ready', value })
            } catch {
                delay = 30000
                if (!stopped) publish({ status: 'error' })
            } finally { gate.busy = false; if (deadline !== undefined) cancel(deadline); deadline = undefined }
        } else {
            timer = schedule(() => {
                if (stopped) return
                if (gate.busy) publish({ status: 'error' })
                void tick()
            }, 15000)
            return
        }
        if (!stopped) timer = schedule(() => { void tick() }, delay)
    }
    void tick()
    return () => {
        stopped = true
        if (timer !== undefined) cancel(timer)
        if (deadline !== undefined) cancel(deadline)
    }
}
