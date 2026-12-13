"""Verifica i runtime di PropertyFees e del wrapper con calldata ABI valida, senza ETH e con gas sufficiente."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


B = 2 ** 256
M = B - 1
T = 2 ** 48 - 1
root = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compileRuntimes():
    with tempfile.TemporaryDirectory() as work:
        subprocess.run(["forge", "build", "--offline", "--quiet", "--out", work + "/out",
                        "--cache-path", work + "/cache", "verification/harness/HistoryAverage.sol",
                        "src/PropertyFees.sol"],
                       cwd=root, check=True, env=dict(os.environ, FOUNDRY_PROFILE="default"))
        artifact = json.loads(Path(work, "out/HistoryAverage.sol/HistoryAverage.json").read_text())
        signature = "average(uint256,uint256,uint256,uint256,uint48)"
        require(artifact["methodIdentifiers"] == {signature: "98bbaf78"}, "ABI inattesa")
        fees = json.loads(Path(work, "out/PropertyFees.sol/PropertyFees.json").read_text())
        library = json.loads(Path(work, "out/BalanceHistory.sol/BalanceHistory.json").read_text())
        source, = [node["src"] for item in library["ast"]["nodes"] if item["nodeType"] == "ContractDefinition"
                   for node in item["nodes"] if node["nodeType"] == "FunctionDefinition" and node["name"] == "average"]
        return artifact["deployedBytecode"], fees["deployedBytecode"], source


def entryPoint(code, sourceMap, source):
    # La mappa compressa eredita i campi omessi dall'istruzione precedente.
    fields = [""] * 5
    entries = []
    for pc, record in zip(code, sourceMap.split(";")):
        for i, value in enumerate(record.split(":")):
            if value:
                fields[i] = value
        if code[pc][0] == "JUMPDEST" and ":".join(fields[:3]) == source:
            entries.append(pc)
    entry, = entries
    return entry


def prove(solver, name, declarations, assumptions, claims):
    variables = "\n".join(f"(declare-const {key} Int)" for key in declarations.split())
    program = f"""
(set-logic QF_NIA)
(set-option :timeout 15000)
{variables}
(assert (and {assumptions}))
(check-sat)
(assert (not (and {' '.join(claims)})))
(check-sat)
"""
    result = subprocess.run([solver, "-in"], input=program, text=True, capture_output=True, timeout=40)
    require(result.returncode == 0 and result.stdout.split() == ["sat", "unsat"],
            f"{name}: {result.stdout} {result.stderr}\n{program}")
    print(name, "OK")


def word(x):
    return f"(<= 0 {x} {M})"


def floorOf(x, d, result):
    return f"(and (<= (* {result} {d}) {x}) (< {x} (* (+ {result} 1) {d})))"


def verify(runtime, solver, source=None):
    # Le divisioni per il controllo di overflow del MUL si cancellano
    # dopo aver provato che il prodotto esatto entra in una parola.
    prove(solver, "DIV di controllo", "a b", f"(> a 0) (>= b 0)",
          ["(= (div (* a b) a) b)"])

    print("SHA256 runtime", hashlib.sha256(bytes.fromhex(runtime["object"][2:])).hexdigest())
    code = {}
    listing = subprocess.check_output(["cast", "disassemble", runtime["object"]], text=True)
    for line in listing.strip().splitlines():
        address, op, *args = line.split()
        code[int(address[:-1], 16)] = (op, args)

    stack = []
    memory = {}
    pop = stack.pop
    push = stack.append
    calldata = dict(zip(range(4, 165, 32), ["a", "b", "c", "e", "d"]))
    claims = []
    products = {}
    combined = False
    pc = 0
    if source:
        pc = entryPoint(code, runtime["sourceMap"], source)
        print("BalanceHistory.average in PropertyFees", hex(pc))
        # Frame interno. I puntatori sono astratti e ammettono solo letture
        # dei quattro campi. Non si può leggere lo stack del chiamante.
        stack.extend(["return", ("wallet", 0), ("custody", 0), "d"])
        memory.update({("wallet", 0): "a", ("wallet", 32): "b",
                       ("custody", 0): "c", ("custody", 32): "e"})

    def combine():
        # Generalizziamo le due parole appena calcolate. Ogni altra dipendenza
        # dagli input originali produrrebbe un simbolo non dichiarato in Z3.
        total = f"(+ (* (+ a c) {B}) b e)"
        valid = f"{word('a')} {word('b')} {word('c')} {word('e')} (<= 1 d {T}) (< {total} (* {B} d))"
        high, low = stack[-2], stack[-3]
        prove(solver, "Somma a due parole", "a b c e d", valid, claims + [
            word(low), f"(<= 0 {high} {T})", f"(= (+ (* {high} {B}) {low}) {total})"])
        stack[-2], stack[-3] = "h", "x"
        claims.clear()

    def arithmetic(op, a, b):
        if op == "ADD" and {a, b} == {"b", "e"}:
            return f"(mod (+ b e) {B})"
        if op in ("ADD", "MUL"):
            result = f"({'+' if op == 'ADD' else '*'} {a} {b})"
            claims.append(word(result))
            if op == "MUL":
                products[result, a] = b
                products[result, b] = a
            return result
        if op == "DIV" and (a, b) in products:
            return f"(ite (= {b} 0) 0 {products[a, b]})"
        require(b == "d", f"Divisore inatteso {b}")
        if a in (M, "x"):
            return ("q" if op == "DIV" else "r") + ("m" if a == M else "l")
        require(op == "DIV", "MOD inatteso")
        return f"(div {a} d)"

    def finish(result):
        require(combined, "Somma mancante")
        total = f"(+ (* h {B}) x)"
        valid = f"""(<= 0 h {T}) {word('x')} (<= 1 d {T}) (< {total} (* {B} d))
            (= {M} (+ (* qm d) rm)) (<= 0 rm) (< rm d) (>= qm 0)
            (= x (+ (* ql d) rl)) (<= 0 rl) (< rl d) (>= ql 0)"""
        prove(solver, "Media e controlli EVM", "h x d qm rm ql rl", valid,
              claims + [word(result), floorOf(total, "d", result)])

    for step in range(1000):
        op, args = code[pc]
        pc += 1
        if source:
            require(op not in ("CALLVALUE", "CALLDATASIZE", "CALLDATALOAD", "MSTORE", "RETURN"),
                    "Accesso esterno al frame")
        if op.startswith("PUSH"):
            width = int(op[4:])
            push(int(args[0], 16) if width else 0)
            pc += width
        elif op.startswith("DUP"):
            push(stack[-int(op[3:])])
        elif op.startswith("SWAP"):
            index = -1 - int(op[4:])
            stack[-1], stack[index] = stack[index], stack[-1]
        elif op == "POP":
            pop()
        elif op == "CALLVALUE":
            push(0)
        elif op == "CALLDATASIZE":
            push(164)
        elif op == "CALLDATALOAD":
            offset = pop()
            push("head" if offset == 0 else calldata[offset])
        elif op == "SHR":
            require(pop() == 224 and pop() == "head", "Selettore inatteso")
            push(0x98bbaf78)
        elif op in ("MLOAD", "MSTORE"):
            offset = pop()
            if source:
                require(isinstance(offset, tuple), "Puntatore inatteso")
                push(memory[offset])
                continue
            require(isinstance(offset, int) and 0 <= offset <= 4096 and offset % 32 == 0, "Memoria inattesa")
            if op == "MSTORE":
                memory[offset] = pop()
            else:
                push(memory[offset])
        elif op == "NOT":
            # NOT(0) prepara il massimo uint subito dopo la somma.
            require(not combined and stack[-1] == 0, "Punto di separazione inatteso")
            combine()
            combined = True
            push(M ^ pop())
        elif op == "AND":
            require({pop(), pop()} == {"d", T}, "Maschera inattesa")
            push("d")
        elif op == "ISZERO":
            a = pop()
            push(int(a == 0) if isinstance(a, int) else f"(ite (= {a} 0) 1 0)")
        elif op in ("LT", "GT", "EQ", "SLT"):
            a, b = pop(), pop()
            if isinstance(a, int) and isinstance(b, int):
                signed = lambda x: x if x < B // 2 else x - B
                push(int({"LT": a < b, "GT": a > b, "EQ": a == b, "SLT": signed(a) < signed(b)}[op]))
            else:
                relation = {"LT": "<", "GT": ">", "EQ": "="}[op]
                push(f"(ite ({relation} {a} {b}) 1 0)")
        elif op == "OR":
            # Si usa solo il predicato di non nullità del risultato.
            require(code[pc][0].startswith("PUSH") and code[pc + 1 + int(code[pc][0][4:])][0] == "JUMPI",
                    "OR non seguito da salto")
            push(f"(ite (and (= {pop()} 0) (= {pop()} 0)) 0 1)")
        elif op in ("ADD", "SUB", "MUL", "DIV", "MOD"):
            a, b = pop(), pop()
            if op == "ADD" and isinstance(b, tuple) and a == 32:
                push((b[0], b[1] + a))
            elif isinstance(a, int) and isinstance(b, int):
                push({"ADD": a + b, "SUB": a - b}[op] % B)
            else:
                require(op != "SUB", "SUB simbolica inattesa")
                push(arithmetic(op, a, b))
        elif op in ("JUMP", "JUMPI"):
            target = pop()
            if source and target == "return":
                require(op == "JUMP" and len(stack) == 1, "Frame di ritorno inatteso")
                return finish(pop())
            condition = pop() if op == "JUMPI" else 1
            if not isinstance(condition, int):
                claims.append(f"(distinct {condition} 0)")
            if condition != 0:
                require(code[target][0] == "JUMPDEST", "Salto non valido")
                pc = target
        elif op == "JUMPDEST":
            continue
        elif op == "RETURN":
            offset = pop()
            require(combined and pop() == 32, "Ritorno inatteso")
            return finish(memory[offset])
        else:
            raise ValueError(f"Opcode inatteso {op} a {pc-1}")
    raise ValueError("RETURN mancante")


if __name__ == "__main__":
    wrapper, fees, source = compileRuntimes()
    solver = sys.argv[1] if len(sys.argv) > 1 else "z3"
    verify(wrapper, solver)
    verify(fees, solver, source)
