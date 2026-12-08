const MAX_RAW_BYTES = 5;
const RAW_BYTES_WIDTH = (MAX_RAW_BYTES * 3) + 2;

function asText(value) {
    return value == null 
         ? '' 
         : String(value);
}

function normalizeAddress(value) {
    const address = asText(value).trim();
    const match = address.match(/^(?:0x)?([A-Fa-f0-9]+)$/);
    
    return match 
         ? match[1].toUpperCase().padStart(8, '0')
         : address;
}

function formatAddress(address) {
    if (!address) {
        return '';
    }

    const offset = /^[A-Fa-f0-9]+$/.test(address)
                 ? address.slice(-8)
                 : address;
                
    return `0x${offset.padStart(8, '0')}: `;
}

function formatBytes(value) {
    const bytes = asText(value).trim().split(/\s+/).filter(Boolean);
    
    const shownBytes = bytes.slice(0, MAX_RAW_BYTES).map(
        byte => `${byte.toUpperCase()} `
    ).join('');
    
    const truncated = bytes.length > MAX_RAW_BYTES 
                    ? `${shownBytes}+ `
                    : shownBytes;
    
    return truncated.padEnd(RAW_BYTES_WIDTH);
}

function formatInstruction(value) {
    const instruction = asText(value);
    const annotationIndex = instruction.indexOf('  ; ');
    
    const body = annotationIndex < 0 
               ? instruction 
               : instruction.slice(0, annotationIndex);
    
    const annotation = annotationIndex < 0 
                     ? '' 
                     : instruction.slice(annotationIndex + 2)
                                  .trimStart();
    
    const match = body.match(/^(\S+)(?:\s+([\s\S]*))?$/);
    
    if (!match) {
        return instruction;
    }

    const mnemonic = match[1];
    const operands = match[2] ?? '';
    const needsMnemonicPadding = operands.length > 0 || annotation.length > 0;
    
    return `${needsMnemonicPadding ? mnemonic.padEnd(14) : mnemonic}`
        + `${operands ? ` ${operands}` : ''}`
        + `${annotation ? ` ${annotation}` : ''}`;
}

function formatDisassemblyDocument(instructions) {
    if (!Array.isArray(instructions)) {
        throw new TypeError('Disassembly instructions must be an array.');
    }

    if (instructions.length === 0) {
        return { text: '', instructionRows: [], sourceLineRows: [] };
    }

    const output = [];
    const instructionRows = [];
    const sourceLineRows = [];
    
    let previousLocation;

    for (const instruction of instructions) {
        const chunkName = asText(instruction.chunkName);
        
        if (chunkName) {
            output.push('');
            output.push(`Subchunk '${chunkName}':`);
            previousLocation = undefined;
        }

        const line = Number.isInteger(instruction.line) && instruction.line > 0
                   ? instruction.line
                   : null;
            
        const sourcePath = asText(instruction.location?.path);
        const sourceKey = line == null ? null : `${sourcePath}\0${line}`;
        
        if (sourceKey != null && sourceKey !== previousLocation) {
            previousLocation = sourceKey;
            
            const sourceLine = asText(instruction.sourceLine).trim();
            
            sourceLineRows.push({
                line: output.length,
                 sourcePath,
                  sourceLine: line 
            });
            
            output.push(`   ; line ${line}:${sourceLine ? ` ${sourceLine}` : ''}`);
        }

        const address = normalizeAddress(instruction.address);
        const offset = /^[A-Fa-f0-9]+$/.test(address) ? address.slice(-8) : '';
        const symbol = asText(instruction.symbol);
        
        if (symbol && offset !== '00000000') {
            output.push(`${symbol}:`);
        }

        const row = output.length;
        output.push(`    ${formatAddress(address)}${formatBytes(instruction.instructionBytes)}${formatInstruction(instruction.instruction)}`);
        
        instructionRows.push({
            address,
            line: row,
            sourcePath,
            sourceLine: line
        });
    }

    return {
        text: output.join('\n'),
        instructionRows,
        sourceLineRows
    };
}

function formatDisassembly(instructions) {
    return formatDisassemblyDocument(
        instructions
    ).text;
}

module.exports = {
    formatDisassembly,
    formatDisassemblyDocument,
    normalizeAddress
};