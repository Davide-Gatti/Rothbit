requires "foundry.md"

module ROTHBIT-SQRT-SHIFT
    imports BOOL
    imports FOUNDRY
    imports INFINITE-GAS
    imports INT-SYMBOLIC

    // A Newton step in OpenZeppelin Math.sqrt has this exact form. For
    // nonnegative X and positive C, its sum is nonnegative, so shifting it
    // right once equals floor division by two. This narrow rule avoids
    // rewriting unrelated symbolic shifts throughout KEVM.
    rule [sqrt-newton-shift]: ((X:Int /Int C:Int) +Int C) >>Int 1
      => ((X /Int C) +Int C) /Int 2
      requires 0 <=Int X andBool 0 <Int C
      [simplification]

endmodule
