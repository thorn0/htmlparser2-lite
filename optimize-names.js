const { gzipSync } = require("node:zlib");
const UglifyJS = require("uglify-js");

const size = (bytes) => gzipSync(bytes, { level: 9 }).length;

function analyze(code, isModule) {
  const ast = UglifyJS.parse(code, { module: isModule });
  ast.figure_out_scope({});
  const options = { toplevel: isModule };
  const ascii = Buffer.byteLength(code) === code.length;
  const bindings = new Map();
  const reserved = new Set();
  ast.walk(
    new UglifyJS.TreeWalker(function (node) {
      if (
        !(node instanceof UglifyJS.AST_SymbolDeclaration) &&
        !(node instanceof UglifyJS.AST_SymbolRef)
      )
        return;
      const { name, start } = node;
      if (!/^[a-zA-Z_$]$/.test(name)) return;
      const def = node.definition();
      const parent = this.parent();
      if (
        def.unmangleable(options) ||
        node.alias?.value === name ||
        parent.key === name ||
        (parent instanceof UglifyJS.AST_DefaultValue &&
          this.parent(1).key === name) ||
        code[start.pos] !== name
      ) {
        reserved.add(name);
        return;
      }
      if (!bindings.has(def)) {
        def.mangled_name = "_binding" + bindings.size;
        bindings.set(def, { name, offsets: [], conflicts: new Set() });
      }
      const offset = ascii
        ? start.pos
        : Buffer.byteLength(code.slice(0, start.pos));
      bindings.get(def).offsets.push(offset);
    }),
  );
  return { bindings, reserved, normalized: ast.print_to_string() };
}

function swapGroup(binding, candidate, fixed) {
  const group = new Set([binding]);
  for (const { conflicts } of group) {
    for (const other of conflicts) {
      if (other.name !== binding.name && other.name !== candidate) continue;
      if (fixed.has(other)) return;
      group.add(other);
    }
  }
  return group;
}

function swap(group, a, b, bytes) {
  for (const binding of group) {
    binding.name = binding.name === a ? b : a;
    for (const offset of binding.offsets)
      bytes[offset] = binding.name.charCodeAt(0);
  }
}

module.exports = function optimizeNames(code, isModule) {
  const { bindings, reserved, normalized } = analyze(code, isModule);
  for (const [{ scope }, binding] of bindings) {
    const conflict = (def) => {
      const other = bindings.get(def);
      if (other && other !== binding) {
        binding.conflicts.add(other);
        other.conflicts.add(binding);
      }
    };
    scope.variables.each(conflict);
    scope.enclosed.forEach(conflict);
  }

  const bytes = Buffer.from(code);
  let gzipSize = size(bytes);
  const ordered = [...bindings.values()].sort(
    (a, b) => b.offsets.length - a.offsets.length,
  );
  const fixed = new Set();
  for (const binding of ordered) {
    if (reserved.has(binding.name)) continue;
    for (const candidate of "abcdefghijklmnopqrstuvwxyz") {
      const current = binding.name;
      if (candidate === current || reserved.has(candidate)) continue;
      const group = swapGroup(binding, candidate, fixed);
      if (!group) continue;
      swap(group, current, candidate, bytes);
      const next = size(bytes);
      if (next < gzipSize) gzipSize = next;
      else swap(group, current, candidate, bytes);
    }
    fixed.add(binding);
  }
  code = bytes.toString();
  if (analyze(code, isModule).normalized !== normalized)
    throw Error("Identifier optimization changed the program");
  return { code, gzipSize };
};
