const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
console.log(escapeRegex('a.b*c[d]e\\f'));
