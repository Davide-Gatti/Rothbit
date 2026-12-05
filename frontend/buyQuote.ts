type Euro = { metadata: { minBuyAmount?: number | null; maxBuyAmount?: number | null } } | undefined


function centsFromLimit(value: number | null | undefined) {

    if (value == null) return null
    const text = String(value)
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null
    const [whole, fraction = ''] = text.split('.')
    return BigInt(whole + fraction.padEnd(2, '0'))
}


function limits(euro: Euro) {

    const minimum = centsFromLimit(euro?.metadata.minBuyAmount) ?? 2000n
    return { min: minimum < 2000n ? 2000n : minimum, max: centsFromLimit(euro?.metadata.maxBuyAmount) }
}


function euros(cents: bigint) {

    return (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') +
        ',' + (cents % 100n).toString().padStart(2, '0') + ' EUR'
}


export function buyAmountIssue(cents: number | null, euro: Euro) {

    if (cents == null || !Number.isSafeInteger(cents) || cents < 0) return 'Inserisci un importo valido in euro.'
    const { min, max } = limits(euro)
    if (BigInt(cents) < min) return 'Importo minimo: ' + euros(min)
    if (max != null && BigInt(cents) > max) return 'La quantità supera l’importo massimo di ' + euros(max) + '.'
    return null
}


export function buyLimitText(euro: Euro) {

    const { min, max } = limits(euro)
    return max == null ? 'Importo minimo: ' + euros(min)
        : 'Importo consentito: da ' + euros(min) + ' a ' + euros(max)
}


export function buyErrorMessage(cause: unknown) {

    let value: unknown = cause instanceof Error ? cause.message : cause
    // Il bridge WDK può racchiudere il messaggio in un errore JSON.
    for (let depth = 0; depth < 3; depth++) {
        if (typeof value === 'string' && value.startsWith('{')) {
            try { value = JSON.parse(value) } catch { break }
        }
        if (value && typeof value === 'object' && 'message' in value) value = value.message
        else break
    }
    const safe = ['Importo minimo: 20,00 EUR', 'Importo inferiore al minimo MoonPay',
        'Importo superiore al massimo MoonPay', 'Asset non disponibile', 'Account in caricamento',
        'Sbloccare il wallet', 'Euro non disponibile su MoonPay', 'Destinazione incompatibile con la rete MoonPay',
        'Wallet cambiato: aggiornare il preventivo', 'Wallet o asset cambiato: aggiornare il preventivo',
        'Wallet o importo cambiato: aggiorna il preventivo', 'Preventivo scaduto: aggiornalo prima di continuare',
        'Preventivo MoonPay non valido', 'Risposta checkout MoonPay non valida', 'Risposta firma MoonPay non valida',
        'Checkout MoonPay non valido. Aggiorna il preventivo.', 'Accesso negato', 'Troppe richieste',
        'Checkout MoonPay non valido o servizio non disponibile', 'Verifica USDT Ethereum non disponibile. Riprova.', 'Verifica token Ethereum non disponibile. Riprova.', 'Verifica MoonPayToken Sepolia non disponibile. Riprova.',
        'Saldo USDT insufficiente per le commissioni Ethereum',
        'Servizio di firma MoonPay non raggiungibile. Riprova.', 'Saldo USDT non disponibile',
        'Importo crypto non valido', 'Saldo insufficiente per la vendita', 'Saldo insufficiente per vendita e commissioni',
        'Vendita in euro non disponibile su MoonPay', 'Identificativo vendita non valido', 'Deposito MoonPay non valido',
        'Ordine MoonPay non disponibile per il deposito', 'Deposito già inviato o in verifica: non ripetere l’invio',
        'Commissione cambiata: aggiorna il deposito', 'Importo del deposito Bitcoin non valido',
        'Precisione vendita non supportata da MoonPay', 'Preventivo deposito cambiato: aggiorna la conferma']
    if (typeof value === 'string' && safe.includes(value)) return value
    return 'Operazione MoonPay non disponibile. Controlla la connessione e riprova.'
}
