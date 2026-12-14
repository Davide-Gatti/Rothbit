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


def point(index):
    return add("base", term("bvmul", 2, index))


def bit(predicate):
    return term("ite", predicate, 1, 0)


def load(out, contract):
    def artifact(name):
        return json.loads((out / f"{name}.sol" / f"{name}.json").read_text())

    target = artifact(contract)
    runtime = target["deployedBytecode"]
    layout = {item["label"]: int(item["slot"]) for item in target["storageLayout"]["storage"]}
    expected = ({"feeHistory": 10} if contract == "LendingPool" else
                {"_balances": 0, "_totalSupply": 2, "balances": 5, "values": 6, "supplies": 7})
    require(expected.items() <= layout.items(), "Layout dello storico cambiato")
    print(contract, hashlib.sha256(bytes.fromhex(runtime["object"][2:])).hexdigest())
    code = {}
    for line in subprocess.check_output(["cast", "disassemble", runtime["object"]], text=True).strip().splitlines():
        address, op, *args = line.split()
        code[int(address[:-1], 16)] = (op, args)

    names = {}
    libraries = ("BalanceHistory",) if contract == "LendingPool" else ("TokenFeeHistory", "Checkpoints", "ERC20")
    for name in libraries:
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
pushFee = "Checkpoints.push"
stamp = term("bvand", "packed", T)
last = point(sub("n", 1))
length = ("slot", "n")
bounds = [le("s", T), le("n", T+1)]


def records():
    for mode, jumps in enumerate([[1,0,0], [1,0,1], [1,1,1,1,0], [1,1,1,1,1,0], [1,1,1,1,1,1]]):
        conditions = [[eq("n",0), eq("v",0)], [eq("n",0), lt(0,"v")],
                      [lt(0,"n"),eq(stamp,"s")], [lt(0,"n"),lt(stamp,"s"),eq("v","prev")],
                      [lt(0,"n"),lt(stamp,"s"),term("distinct","v","prev")]]
        step = Step(record, ["slot","v"], jumps, bounds + conditions[mode])
        step.reads = [length]
        if mode >= 2:
            step.reads += [length, (last,"packed")]
        if mode >= 3:
            step.reads.append((add(last,1),"prev"))
        if mode == 2:
            step.writes = [(add(last,1),"v")]
        if mode in (1,4):
            new = point("n")
            step.reads += [length, (new,"extra")]
            saved = term("bvor",term("bvand","extra",M ^ T),"s")
            step.writes = [("slot",add("n",1)),(new,saved),(add(new,1),"v")]
        step.run()
        step.prove([])


def feeHistory():
    for mode, jumps in enumerate([[1], [0,1,1,0], [0,1,1,1]]):
        conditions = [[eq("n",0)], [lt(0,"n"),eq("key","s")], [lt(0,"n"),lt("key","s")]]
        step = Step(pushFee, ["slot","s","v"], jumps, bounds + conditions[mode])
        previous = point(sub("n",1))
        step.reads = [length]
        if mode:
            step.reads += [(previous,"key"), (add(previous,1),"prev")]
        if mode == 1:
            step.writes = [(add(previous,1),"v")]
        else:
            step.reads.append(length)
            step.writes = [("slot",add("n",1)),(point("n"),"s"),(add(point("n"),1),"v")]
        step.run()
        step.prove(["prev" if mode else 0,"v"])

    step = Step("TokenFeeHistory.recordFeeValue", ["v"], [], bounds)
    step.calls = [(pushFee,[6,"s","v"],["prev","v"])]
    step.run()
    step.prove([])


def updates():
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
                    step.calls.append((pushFee,["traceA","s",left],["prev",left]))
                if not burn:
                    step.hashes += [receiver,(["receiver",5],"traceB")]
                    step.reads.append(("balB",right))
                    step.calls.append((pushFee,["traceB","s",right],["prev",right]))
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
                        "src/Tokens/TAG.sol","src/Tokens/Property.sol","src/Lending/LendingPool.sol"],
                       env=dict(os.environ,FOUNDRY_PROFILE="default"),check=True)
        for contract in ("TAG","Property"):
            code, entries = load(out,contract)
            feeHistory()
            updates()
        code, entries = load(out,"LendingPool")
        records()
