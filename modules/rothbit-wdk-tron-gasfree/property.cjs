// Il conto TRON firmatario è già creato da WDK: non esportare le sue chiavi.
function propertyOperations(account) {

    const owner = account._ownerAccount
    const transaction = async ({ token, recipient, amount, recover = false }, feeLimit) => {
        if (typeof token !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(token) ||
            typeof recipient !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(recipient) ||
            !/^\d+$/.test(String(amount)) || BigInt(amount) <= 0n || typeof recover !== 'boolean') {
            throw new Error('Trasferimento Property non valido')
        }
        if (feeLimit !== undefined && (!/^\d+$/.test(String(feeLimit)) || BigInt(feeLimit) <= 0n || BigInt(feeLimit) > 100000000n)) {
            throw new Error('Limite commissione Property non valido')
        }
        if (recover && recipient !== await owner.getAddress()) throw new Error('Il recupero deve raggiungere il conto TRON del wallet')
        if (recover && BigInt(amount) !== await account.getTokenBalance(token)) throw new Error('Saldo GasFree cambiato: aggiorna la stima')
        return {
            contractAddress: recover ? await account.getAddress() : token,
            functionSelector: recover ? 'retrieve(address)' : 'transfer(address,uint256)',
            parameters: recover ? [{ type: 'address', value: token }] : [
                { type: 'address', value: recipient }, { type: 'uint256', value: String(amount) }
            ],
            options: { feeLimit: Number(feeLimit ?? 100000000n) }
        }
    }
    account.getPropertyFeeAccount = async () => ({ address: await owner.getAddress(), balance: await owner.getBalance() })
    account.getNativePropertyBalance = token => owner.getTokenBalance(token)
    const simulate = async tx => {
        const result = await owner._tronWeb.transactionBuilder.triggerConstantContract(
            tx.contractAddress, tx.functionSelector, {}, tx.parameters, await owner.getAddress())
        if (!result.result?.result || result.result.message || result.result.code) throw new Error('Simulazione Property fallita: operazione rifiutata dal contratto')
    }
    account.quotePropertyTransfer = async options => {
        const tx = await transaction(options)
        await simulate(tx)
        return owner.quoteSendTransaction(tx)
    }
    let sending = false
    account.transferProperty = async (options, maxFee) => {
        if (sending) throw new Error('Invio Property già in corso')
        sending = true
        try {
            const tx = await transaction(options, maxFee)
            await simulate(tx)
            const quote = await owner.quoteSendTransaction(tx)
            if (maxFee === undefined || quote.fee > BigInt(maxFee)) throw new Error('Commissione cambiata: aggiorna la stima')
            if (quote.fee > await owner.getBalance()) throw new Error('Saldo TRX insufficiente nel conto firmatario')
            // WDK firma e pubblica la chiamata; feeLimit limita l’energia anche sul nodo.
            const previous = owner._config
            owner._config = { ...previous, transactionMaxFee: BigInt(maxFee) }
            try { return await owner.sendTransaction(tx) }
            finally { owner._config = previous }
        } finally { sending = false }
    }
    account.getPropertyTransaction = async hash => {
        try { return await owner.getTransaction(hash) }
        catch (cause) {
            if (cause?.name === 'NoSuchElementError') return { hash, finality: 'pending' }
            throw cause
        }
    }
}

module.exports = propertyOperations
