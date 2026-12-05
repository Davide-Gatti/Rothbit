import type { SendRecord } from '../runtime/sendTransaction'


export function sendResultPresentation(record: SendRecord | null, busy: boolean, error: string, operation: 'send' | 'swap' = 'send') {

    const presentation = resultPresentation(record, busy, error)
    return operation === 'swap' ? { ...presentation, title: presentation.title.replace('Invio', 'Scambio'),
        description: presentation.description.replaceAll('invio', 'scambio') } : presentation
}


function resultPresentation(record: SendRecord | null, busy: boolean, error: string) {

    if (busy) return { title: 'Invio in corso', label: 'IN ELABORAZIONE', icon: '◷', color: '#79DFFF',
        description: 'Stiamo preparando il tuo invio. Attendi senza chiudere questa schermata.', canRestart: false }
    if (record?.status === 'confirmed') return { title: 'Invio completato', label: 'CONFERMATO', icon: '✓', color: '#68E5BA',
        description: 'La blockchain ha confermato il tuo invio.', canRestart: true }
    if (record?.status === 'failed') return { title: 'Invio non completato', label: 'NON RIUSCITO', icon: '!', color: '#FFACA7',
        description: 'La rete non ha completato questa operazione. Puoi preparare un nuovo invio.', canRestart: true }
    if (record?.status === 'pending') return { title: 'In attesa di conferma', label: 'INVIATO ALLA RETE', icon: '◷', color: '#F5D078',
        description: error ? 'Il tuo invio è registrato. La conferma non è momentaneamente raggiungibile: continuiamo a controllare.'
            : 'Il tuo invio è registrato. Ti aggiorneremo appena la rete lo conferma.', canRestart: false }
    if (record) return { title: 'Invio da verificare', label: 'ESITO DA VERIFICARE', icon: '?', color: '#F5D078',
        description: 'L’esito non è ancora disponibile. Prima di un nuovo invio, verifica questa operazione.', canRestart: false }
    const description = /Saldo USDT insufficiente/i.test(error) ? error
        : /Saldo insufficiente/i.test(error) ? 'Il saldo non basta per l’importo e le commissioni. Riduci l’importo e riprova.'
        : /[Ii]ndirizzo.*non valido/.test(error) ? 'Controlla l’indirizzo del destinatario e la rete scelta.'
        : /importo valido/i.test(error) ? 'Inserisci un importo maggiore di zero, con i decimali previsti per questa valuta.'
        : /wallet|[Ss]bloccare|[Ss]blocca/.test(error) ? 'Controlla che il wallet sia sbloccato e che la rete selezionata sia corretta.'
        : 'Non è stato possibile completare la preparazione. Controlla la connessione e riprova.'
    return { title: 'Invio non disponibile', label: 'DA CONTROLLARE', icon: '!', color: '#FFACA7', description, canRestart: false }
}
