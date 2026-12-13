"""Verifica modulare dei passi interni Solidity. Ogni salto simbolico è un obbligo Z3."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


verified = set()
M = 2**256 - 1
T = 2**48 - 1


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def bv(x):
    return f"(_ bv{x} 256)" if isinstance(x, int) else x


def term(op, *args):
    return f"({op} {' '.join(map(bv, args))})"


def eq(a, b):
    return term("=", a, b)


def lt(a, b):
    return term("bvult", a, b)


def le(a, b):
    return term("bvule", a, b)


def add(a, b):
    return term("bvadd", a, b)


def sub(a, b):
    return term("bvsub", a, b)


def point(index, width=3):
    return add("base", term("bvmul", width, index))


def bit(predicate):
    return term("ite", predicate, 1, 0)


def load(out, contract):
    def artifact(name):
        return json.loads((out / f"{name}.sol" / f"{name}.json").read_text())

    target = artifact(contract)
    runtime = target["deployedBytecode"]
    layout = {item["label"]: int(item["slot"]) for item in target["storageLayout"]["storage"]}
    expected = ({"propertyCustody": 17, "tagCustody": 18} if contract == "PropertyFees" else
                {"_balances": 0, "_totalSupply": 2, "balances": 5, "values": 6, "supplies": 7})
    require(expected.items() <= layout.items(), "Layout dello storico cambiato")
    print(contract, hashlib.sha256(bytes.fromhex(runtime["object"][2:])).hexdigest())
    code = {}
    for line in subprocess.check_output(["cast", "disassemble", runtime["object"]], text=True).strip().splitlines():
        address, op, *args = line.split()
        code[int(address[:-1], 16)] = (op, args)

    names = {}
    for name in ("BalanceHistory", "TokenFeeHistory", "Checkpoints", "Math", "ERC20"):
        for item in artifact(name)["ast"]["nodes"]:
            for node in item.get("nodes", []):
                if node["nodeType"] == "FunctionDefinition":
                    names[node["src"]] = name + "." + node["name"]

    entries = {}
    fields = [""] * 5
    for pc, record in zip(code, runtime["sourceMap"].split(";")):
        for i, value in enumerate(record.split(":")):
            if value:
                fields[i] = value
        key = names.get(":".join(fields[:3]))
        if key and code[pc][0] == "JUMPDEST":
            entries.setdefault(key, []).append(pc)
    return code, entries


class Step:
    def __init__(self, function, args, decisions, assumptions):
        self.name = function
        self.pc = entries[function][0]
        self.stack = ["return", *args]
        self.memory = {64: 128}
        self.decisions = list(decisions)
        self.assumptions = assumptions
        self.claims = []
        self.reads = []
        self.writes = []
        self.calls = []
        self.hashes = []
        self.products = []
        self.storage = {}

    def match(self, actual, expected):
        require(len(actual) == len(expected), (self.name, actual, expected))
        for a, b in zip(actual, expected):
            if a != b:
                self.claims.append(eq(a, b))

    def prove(self, expected, pair=False):
        require(not any([self.decisions, self.reads, self.writes, self.calls, self.hashes, self.products]),
                (self.name, vars(self)))
        if pair:
            pointer, = self.stack
            self.match([self.memory[pointer], self.memory[pointer+32]], expected)
        else:
            self.match(self.stack, expected)
        variables = """slot base n s v packed prev extra h x y z q lo hi key root cut
                       amount sender receiver debit credit supply balA balB traceA traceB mm product"""
        declarations = "\n".join(f"(declare-const {v} (_ BitVec 256))" for v in variables.split())
        query = f"""(set-logic QF_BV)
(set-option :timeout 20000)
{declarations}
(assert (and true {' '.join(self.assumptions)}))
(check-sat)
(assert (not (and true {' '.join(self.claims)})))
(check-sat)"""
        # I tre contratti condividono parte delle stesse istruzioni.
        # Riusa esclusivamente obblighi SMT identici nella stessa esecuzione.
        if query in verified:
            print(self.name, "OK (formula identica)", flush=True)
            return
        result = subprocess.run([solver, "-in"], input=query, text=True, capture_output=True, timeout=45)
        require(result.returncode == 0 and result.stdout.split() == ["sat", "unsat"],
                (self.name, result.stdout, result.stderr, self.claims[:3]))
        verified.add(query)
        print(self.name, "OK", flush=True)

    def run(self, stop=None):
        stack = self.stack
        pop, push = stack.pop, stack.append
        for i in range(1200):
            if self.pc == "return" or (i and self.pc == stop):
                return
            if self.calls and self.pc == entries[self.calls[0][0]][0]:
                name, args, results = self.calls.pop(0)
                self.match(stack[-len(args):], args)
                del stack[-len(args):]
                self.pc = pop()
                if isinstance(results, tuple):
                    ptr = self.memory[64]
                    self.memory.update({ptr: results[0], ptr+32: results[1], 64: ptr+64})
                    push(ptr)
                else:
                    stack.extend(results)
                continue
            op, args = code[self.pc]
            self.pc += 1
            if op.startswith("PUSH"):
                size = int(op[4:])
                push(int(args[0], 16) if size else 0)
                self.pc += size
            elif op.startswith("DUP"):
                push(stack[-int(op[3:])])
            elif op.startswith("SWAP"):
                j = -1-int(op[4:])
                stack[j], stack[-1] = stack[-1], stack[j]
            elif op == "POP":
                pop()
            elif op == "TIMESTAMP":
                push("s")
            elif op in ("MLOAD", "MSTORE"):
                offset = pop()
                require(isinstance(offset, int) and offset % 32 == 0 and offset < 4096, offset)
                if op == "MLOAD":
                    push(self.memory[offset])
                else:
                    self.memory[offset] = pop()
            elif op == "KECCAK256":
                start, size = pop(), pop()
                require(start == 0 and size in (32, 64), (start, size))
                inputs, output = self.hashes.pop(0) if self.hashes else (["slot"], "base")
                self.match([self.memory[k] for k in range(0, size, 32)], inputs)
                push(output)
            elif op == "SLOAD":
                location, value = self.reads.pop(0)
                self.match([pop()], [location])
                if self.name == "TokenFeeHistory._update":
                    self.match([self.storage[location]], [value])
                push(value)
            elif op == "SSTORE":
                location, expected = self.writes.pop(0)
                address, actual = pop(), pop()
                self.match([address, actual], [location, expected])
                self.storage[location] = actual
            elif op in ("JUMP", "JUMPI"):
                target = pop()
                if op == "JUMPI":
                    take = self.decisions.pop(0)
                    self.claims.append(eq(bit(eq(pop(), 0)), 1-take))
                    if not take:
                        continue
                require(target == "return" or code[target][0] == "JUMPDEST", target)
                self.pc = target
            elif op == "LOG3":
                require(pop() == self.memory[64] and pop() == 32, "Log inatteso")
                pop(), pop(), pop()
            elif op == "JUMPDEST":
                continue
            elif op == "NOT":
                push(M ^ pop())
            elif op == "ISZERO":
                push(bit(eq(pop(), 0)))
            elif op in ("LT", "GT", "EQ"):
                a, b = pop(), pop()
                push(bit({"LT": lt(a,b), "GT": lt(b,a), "EQ": eq(a,b)}[op]))
            elif op == "MULMOD" or (op == "MUL" and self.products):
                expected, result = self.products.pop(0)
                self.match([pop(), pop()], expected)
                if op == "MULMOD":
                    self.match([pop()], [M])
                require((op == "MULMOD") == (result == "mm"), op)
                push(result)
            elif op in ("ADD", "SUB", "AND", "OR", "XOR", "DIV", "MUL", "EXP", "SHL"):
                a, b = pop(), pop()
                if isinstance(a, int) and isinstance(b, int):
                    operations = {"ADD": lambda: a+b, "SUB": lambda: a-b, "MUL": lambda: a*b,
                                  "EXP": lambda: pow(a,b,M+1), "SHL": lambda: b << a if a < 256 else 0,
                                  "AND": lambda: a & b, "OR": lambda: a | b, "XOR": lambda: a ^ b,
                                  "DIV": lambda: a//b if b else 0}
                    push(operations[op]() & M)
                elif op == "DIV":
                    require(isinstance(b, int) and b > 0, b)
                    push(term("bvudiv", a, b))
                else:
                    require(op not in ("EXP","SHL"), op)
                    push(term("bv"+op.lower(), a, b))
            else:
                raise ValueError((self.name, hex(self.pc-1), op))
        raise ValueError("Percorso incompleto")


record = "BalanceHistory.record"
extend = "BalanceHistory.extend"
lookup = "BalanceHistory.cumulativeAt"
binary = "Checkpoints._upperBinaryLookup"
recent = "Checkpoints.upperLookupRecent"
pushFee = "Checkpoints.push"
stamp = term("bvand", "packed", T)
last = point(sub("n", 1))
length = ("slot", "n")
bounds = [le("s", T), le("n", T+1)]


def records():
    for mode, jumps in enumerate([[1,0,1], [1,0,0], [1,1,1,1,0], [1,1,1,1,1,1], [1,1,1,1,1,0,1]]):
        conditions = [[eq("n",0), eq("v",0)], [eq("n",0), lt(0,"v")],
                      [lt(0,"n"),eq(stamp,"s")], [lt(0,"n"),lt(stamp,"s"),eq("v","prev")],
                      [lt(0,"n"),lt(stamp,"s"),term("distinct","v","prev"),le("h",T)]]
        step = Step(record, ["slot","v"], jumps, bounds + conditions[mode])
        step.reads = [length]
        if mode >= 2:
            step.reads += [length, (last,"packed")]
        if mode >= 3:
            step.reads.append((add(last,2),"prev"))
        if mode == 2:
            step.writes = [(add(last,2),"v")]
        if mode in (1,4):
            high, low = (0,0) if mode == 1 else ("h","x")
            if mode == 4:
                step.calls = [(extend, [last,"s"], (high,low))]
            new = point("n")
            step.reads += [length, (new,"extra")]
            saved = term("bvor",term("bvand","extra",M ^ (2**96-1)),add("s",term("bvshl",high,48)))
            step.writes = [("slot",add("n",1)),(new,saved),(add(new,1),low),(add(new,2),"v")]
        step.run()
        step.prove([])


def arithmetic():
    # I due residui del prodotto sono generalizzati secondo il lemma 1.
    upper = sub(sub("mm","product"), bit(lt("mm","product")))
    high = term("bvand",term("bvlshr","packed",48),T)
    low = add("x","product")
    step = Step(extend, ["slot","s"], [1,1,1], bounds + [le(stamp,"s"),le(upper,T)])
    step.reads = [(add("slot",2),"v"),("slot","packed"),(add("slot",1),"x"),("slot","packed")]
    step.products = [(["v",sub("s",stamp)],"mm"),([sub("s",stamp),"v"],"product")]
    step.run()
    step.prove([add(add(high,upper),bit(lt(low,"x"))),low], True)

    for borrow in (0,1):
        ordered = term("bvule",term("concat","h","x"),term("concat","y","z"))
        step = Step("BalanceHistory.integral", ["slot","q","s"], [borrow,1,1],
                    [ordered,le("h",T),le("y",T),eq(bit(lt("z","x")),borrow),le("q","s")])
        step.calls = [(lookup,["slot","s"],("y","z")), (lookup,["slot","q"],("h","x"))]
        step.run()
        step.prove([sub(sub("y","h"),borrow),sub("z","x")], True)


def search(function):
    fee = function == binary
    entry = entries[function][0]
    loop = next(pc for pc in code if pc > entry and code[pc][0] == "JUMPDEST")
    valid = [le("lo","hi"), le("hi","n"), le("n",T+1)]
    mid = add(term("bvand","lo","hi"),term("bvudiv",term("bvxor","lo","hi"),2))
    pivot = "packed" if fee else stamp
    for mode in range(4):
        active = mode < 2
        conditions = [lt("lo","hi"),eq(bit(le(pivot,"q")),mode)] if active else [
            eq("lo","hi"), eq(bit(lt(0,"lo")),mode-2)]
        jumps = ([[0,0],[0,1,1],[1],[1]] if fee else [[0,1,0],[0,1,1,1],[1,0],[1,1,1,1]])[mode]
        args = ["slot","q"] + (["lo","hi"] if fee else [])
        step = Step(function, args, jumps, valid + conditions)
        if not fee:
            step.reads = [length]
        step.run(loop)
        require(step.pc == loop, "Ingresso ciclo")
        if not fee:
            step.match(step.stack[-2:], [0,"n"])
            step.stack[-2:] = ["lo","hi"]
        offset = -3 if fee else -2
        before = step.stack.copy()
        step.match(before[offset:offset+2 if fee else None], ["lo","hi"])
        # Il ciclo può solo modificare la memoria scratch per keccak256.
        preserved = {i: x for i,x in step.memory.items() if i >= 64}
        if active:
            step.reads = ([] if fee else [length]) + [(point(mid,2 if fee else 3),"packed")]
        elif mode == 3 and not fee:
            step.reads = [length]
            step.calls = [(extend,[point(sub("lo",1)),"q"],("h","x"))]
        step.run(loop)
        if active:
            require(step.pc == loop, "Passo ciclo")
            require(preserved == {i: x for i,x in step.memory.items() if i >= 64}, "Memoria del ciclo")
            before[offset+(1-mode)] = mid if mode == 0 else add(mid,1)
            step.claims += [le("lo",mid),lt(mid,"hi")]
            step.prove(before)
        elif fee:
            step.prove(["lo"])
        else:
            step.prove([0,0] if mode == 2 else ["h","x"], True)


def feeHistory():
    for mode, jumps in enumerate([[1], [0,1,1,0], [0,1,1,1]]):
        conditions = [[eq("n",0)], [lt(0,"n"),eq("key","s")], [lt(0,"n"),lt("key","s")]]
        step = Step(pushFee, ["slot","s","v"], jumps, bounds + conditions[mode])
        previous = point(sub("n",1),2)
        step.reads = [length]
        if mode:
            step.reads += [(previous,"key"), (add(previous,1),"prev")]
        if mode == 1:
            step.writes = [(add(previous,1),"v")]
        else:
            step.reads.append(length)
            step.writes = [("slot",add("n",1)),(point("n",2),"s"),(add(point("n",2),1),"v")]
        step.run()
        step.prove(["prev" if mode else 0,"v"])

    for mode in range(3):
        for found in range(int(mode == 2), 2):
            pivot = sub("n","root")
            lo = add(pivot,1) if mode == 2 else 0
            hi = pivot if mode == 1 else "n"
            valid = [le(lo,"cut"),le("cut",hi),eq(bit(lt(0,"cut")),found)]
            valid += [lt(5,"n"),le(1,"root"),le("root","n"),eq(bit(le("key","q")),mode-1)] if mode else [le("n",5)]
            jumps = [[1],[0,1,0],[0,1,1,1]][mode] + ([0,1] if found else [1])
            step = Step(recent, ["slot","q"], jumps, bounds + valid)
            step.reads = [length]
            if mode:
                step.calls.append(("Math.sqrt",["n"],["root"]))
                step.reads.append((point(pivot,2),"key"))
            step.calls.append((binary,["slot","q",lo,hi],["cut"]))
            if found:
                step.reads.append((add(point(sub("cut",1),2),1),"v"))
            step.run()
            step.prove(["v" if found else 0])

    for active in (0,1):
        step = Step("TokenFeeHistory.feeTermsBefore", ["q"], [1,1,1] if active else [0],
                    [eq(bit(lt(0,"q")),active)])
        step.pc = entries[step.name][-1]
        if active:
            step.calls = [(recent,[6,sub("q",1)],["x"]),(recent,[7,sub("q",1)],["y"])]
        step.run()
        step.prove(["x","y"] if active else [0,0])

    step = Step("TokenFeeHistory.recordFeeValue", ["v"], [], bounds)
    step.calls = [(pushFee,[6,"s","v"],["prev","v"])]
    step.run()
    step.prove([])


def updates():
    # Collegamento fra il wallet richiesto e lo stesso mapping scritto da _update.
    step = Step("TokenFeeHistory.balanceIntegral", ["sender","q","key"], [0,1],
                [le("sender",2**160-1),le("q","key"),le("key","s"),le("s",T)])
    step.pc = entries[step.name][-1]
    step.hashes = [(["sender",5],"traceA")]
    step.calls = [("BalanceHistory.integral",["traceA","q","key"],("h","x"))]
    step.run()
    step.prove(["h","x"], True)

    # Operazioni valide, inclusi importo nullo e mittente uguale al destinatario.
    for mode in ("mint","burn","transfer","self"):
        for positive in (0,1):
            mint = mode == "mint"
            burn = mode == "burn"
            same = mode == "self"
            valid = [le("sender",2**160-1), le("receiver",2**160-1),
                     eq(bit(eq("sender",0)),int(mint)), eq(bit(eq("receiver",0)),int(burn)),
                     eq(bit(eq("sender","receiver")),int(same)),eq(bit(lt(0,"amount")),positive)]
            if not mint:
                valid += [le("amount","debit"),le("debit","supply")]
            if mint:
                valid += [le("supply",sub(M,"amount")),le("credit","supply")]
            elif not burn and not same:
                valid.append(le("credit",sub("supply","debit")))
            jumps = [int(not mint),1,int(not burn)]
            if not positive:
                jumps += [1,0]
            elif same:
                jumps += [0,0]
            else:
                jumps += [0,1,int(mint),int(burn),int(mint),int(not (mint or burn))]
            step = Step("TokenFeeHistory._update", ["sender","receiver","amount"], jumps, valid)
            step.storage = {"balA": "debit", "balB": "credit", 2: "supply"}
            left = sub("debit","amount")
            right = "debit" if same else add("credit","amount")
            total = add("supply","amount") if mint else sub("supply","amount")
            sender = (["sender",0],"balA")
            receiver = (["receiver",0],"balA" if same else "balB")
            if mint:
                step.reads.append((2,"supply"))
                step.writes.append((2,total))
            else:
                step.hashes += [sender,sender]
                step.reads.append(("balA","debit"))
                step.writes.append(("balA",left))
            if burn:
                step.reads.append((2,"supply"))
                step.writes.append((2,total))
            else:
                step.hashes.append(receiver)
                step.reads.append((receiver[1],left if same else "credit"))
                step.writes.append((receiver[1],right))
            if positive and not same:
                if not mint:
                    step.hashes += [sender,(["sender",5],"traceA")]
                    step.reads.append(("balA",left))
                    step.calls.append((record,["traceA",left],[]))
                if not burn:
                    step.hashes += [receiver,(["receiver",5],"traceB")]
                    step.reads.append(("balB",right))
                    step.calls.append((record,["traceB",right],[]))
                if mint or burn:
                    step.reads.append((2,total))
                    step.calls.append((pushFee,[7,"s",total],["prev",total]))
            step.run()
            step.prove([])


if __name__ == "__main__":
    os.chdir(Path(__file__).resolve().parents[1])
    solver = sys.argv[1] if len(sys.argv)>1 else "z3"
    with tempfile.TemporaryDirectory() as work:
        out = Path(work,"out")
        subprocess.run(["forge","build","--offline","--quiet","--out",out,"--cache-path",work+"/cache",
                        "src/Tokens/TAG.sol","src/Tokens/Property.sol","src/PropertyFees.sol"],
                       env=dict(os.environ,FOUNDRY_PROFILE="default"),check=True)
        for contract in ("TAG","Property","PropertyFees"):
            code, entries = load(out,contract)
            if contract != "PropertyFees":
                feeHistory()
                updates()
            records()
            arithmetic()
            search(lookup)
            if contract != "PropertyFees":
                search(binary)
