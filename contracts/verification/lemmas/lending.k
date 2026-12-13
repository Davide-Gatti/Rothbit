requires "kontrol.md"

module LENDING-ARITHMETIC [symbolic]
    imports KONTROL-BASE

    // XOR cancels independently at each bit.
    rule [lending-xor-cancel]:
        X xorInt (X xorInt Y) => Y
        [simplification]

    rule [lending-xor-zero]:
        X xorInt 0 => X
        [simplification]

    // K integers only. Keep the EVM overflow checks in the execution path.
    rule [lending-ceil]:
        bool2Word(0 <Int (N modInt D)) +Int (N /Int D)
        => ((N +Int D) -Int 1) /Int D
        requires 0 <=Int N andBool 0 <Int D
        [simplification]
    // The quotient and remainder can use opposite factor orders.
    rule [lending-ceil-swapped]:
        bool2Word(0 <Int ((A *Int B) modInt D)) +Int ((B *Int A) /Int D)
        => (((B *Int A) +Int D) -Int 1) /Int D
        requires 0 <=Int A andBool 0 <=Int B andBool 0 <Int D
        [simplification]

    rule [lending-exact-left]:
        (D *Int A) modInt D => 0
        requires 0 <Int D andBool 0 <=Int A
        [simplification]

    rule [lending-exact-right]:
        (A *Int D) modInt D => 0
        requires 0 <Int D andBool 0 <=Int A
        [simplification]

    // Same-block repayment with one borrower leaves equal debt and shares.
    rule [lending-exact-quotient]:
        (D *Int D) /Int D => D
        requires 0 <Int D
        [simplification]
endmodule
