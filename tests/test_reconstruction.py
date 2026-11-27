"""Check recovered source against the supplied Python 3.12 bytecode."""

import bisect
import dis
import marshal
from pathlib import Path
import sys
import types
import unittest

ROOT = Path(__file__).resolve().parents[1]
MODULES = (
    "active_window_tracker",
    "browser_history_reader",
    "device_info",
    "local_database",
    "login_ui",
    "main",
    "session_tracker",
    "sync_worker",
)


def normalized_code(code):
    # Source formatting changes line tables and no-op offsets. Resolve jumps
    # and exception ranges to instruction positions so those remain checked.
    instructions = [
        instruction
        for instruction in dis.get_instructions(code)
        if instruction.opname not in ("NOP", "RESUME", "EXTENDED_ARG")
    ]
    offsets = [instruction.offset for instruction in instructions]

    def position(offset):
        return bisect.bisect_left(offsets, offset)

    operations = []
    for instruction in instructions:
        if instruction.opcode in dis.hasjabs or instruction.opcode in dis.hasjrel:
            argument = ("jump", position(instruction.argval))
        elif isinstance(instruction.argval, types.CodeType):
            argument = ("code", instruction.argval.co_name)
        elif instruction.opname == "KW_NAMES":
            argument = repr(code.co_consts[instruction.arg])
        elif instruction.opname == "LOAD_CONST":
            argument = repr(instruction.argval)
        elif instruction.opname in ("LOAD_GLOBAL", "LOAD_ATTR", "LOAD_SUPER_ATTR"):
            argument = instruction.argrepr
        else:
            argument = instruction.argval
        operations.append((instruction.opname, argument))
    exceptions = [
        (
            position(entry.start),
            position(entry.end),
            position(entry.target),
            entry.depth,
            entry.lasti,
        )
        for entry in dis.Bytecode(code).exception_entries
    ]
    signature = (
        code.co_argcount,
        code.co_posonlyargcount,
        code.co_kwonlyargcount,
        code.co_flags,
        code.co_freevars,
        code.co_cellvars,
    )
    return operations, exceptions, signature


@unittest.skipUnless(
    sys.version_info[:2] == (3, 12), "Reference bytecode requires Python 3.12"
)
class ReconstructionTests(unittest.TestCase):
    def compare_code(self, original, reconstructed, location):
        with self.subTest(location=location):
            self.assertEqual(normalized_code(original), normalized_code(reconstructed))
        original_children = [
            v for v in original.co_consts if isinstance(v, types.CodeType)
        ]
        recovered_children = [
            v for v in reconstructed.co_consts if isinstance(v, types.CodeType)
        ]
        self.assertEqual(len(original_children), len(recovered_children), location)
        for index, (left, right) in enumerate(
            zip(original_children, recovered_children)
        ):
            self.compare_code(left, right, f"{location}.{left.co_name}[{index}]")

    def test_all_modules_match_reference_instructions(self):
        for name in MODULES:
            original = marshal.loads(
                (ROOT / "bytecode" / f"{name}.pyc").read_bytes()[16:]
            )
            reconstructed = compile(
                (ROOT / f"{name}.py").read_text(), f"{name}.py", "exec"
            )
            self.compare_code(original, reconstructed, name)


if __name__ == "__main__":
    unittest.main()
