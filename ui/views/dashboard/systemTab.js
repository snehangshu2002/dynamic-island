import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {Bar, label} from './widgets.js';
import {COLORS, CoreBars, Sparkline} from './graph.js';
import {
    NO_VALUE, formatMem, formatPercent, formatRate, formatTemp, formatUptime, formatUsage, toneFor,
} from './format.js';
import {VERTICAL} from '../../../core/compat.js';

const PROC_ROWS = 6;

// btop-inspired System tab. Built once; update() only rewrites text, bar scales and graph data.
// Every field may be null (basic mode before the provider's detail data arrives).
export class SystemTab {
    constructor() {
        this.actor = new St.BoxLayout({style_class: 'di-dash-system', x_expand: true, y_expand: true});
        this.actor.add_child(this._buildLeft());
        this.actor.add_child(this._buildRight());
    }

    _column(extraClass) {
        return new St.BoxLayout({
            style_class: `di-dash-column ${extraClass}`,
            ...VERTICAL,
            x_expand: true,
            y_expand: true,
        });
    }

    _meter(name) {
        const row = new St.BoxLayout({style_class: 'di-dash-meter'});
        const bar = new Bar();
        const value = label(NO_VALUE, 'di-dash-meter-value', {x_align: Clutter.ActorAlign.END});
        row.add_child(label(name, 'di-dash-meter-name'));
        row.add_child(bar.actor);
        row.add_child(value);
        return {row, bar, value};
    }

    _buildLeft() {
        const col = this._column('di-dash-column-left');
        col.x_expand = false;

        // Labelled bars with a value, as a meter list; the CPU history and per-core
        // bars sit under the CPU row. The graphs are short so seven rows fit the tab.
        this._cpu = this._meter('CPU');
        this._cpuGraph = new Sparkline([{color: COLORS.normal}], 34);
        this._cores = new CoreBars(24);
        col.add_child(this._cpu.row);
        col.add_child(this._cpuGraph.actor);
        col.add_child(this._cores.actor);

        this._ram = this._meter('RAM');
        this._swap = this._meter('Swap');
        this._disk = this._meter('Disk');
        // GPU and temperature rows are shown only when the machine reports them (AMD or Intel
        // RC6 load; hwmon/thermal temperature).
        this._gpu = this._meter('GPU');
        this._temp = this._meter('Temp');
        this._gpu.row.visible = false;
        this._temp.row.visible = false;
        for (const m of [this._ram, this._swap, this._disk, this._gpu, this._temp])
            col.add_child(m.row);
        return col;
    }

    _buildRight() {
        const col = this._column('di-dash-column-right');

        const netRow = new St.BoxLayout({style_class: 'di-dash-head'});
        this._down = label(`↓ ${NO_VALUE}`, 'di-dash-value di-dash-net-down', {x_expand: true});
        this._up = label(`↑ ${NO_VALUE}`, 'di-dash-value di-dash-net-up');
        netRow.add_child(this._down);
        netRow.add_child(this._up);
        this._netGraph = new Sparkline([{color: COLORS.down}, {color: COLORS.up}], 58);
        col.add_child(netRow);
        col.add_child(this._netGraph.actor);

        const info = new St.BoxLayout({style_class: 'di-dash-info'});
        this._uptime = label(`Up ${NO_VALUE}`, 'di-dash-dim', {x_expand: true});
        this._load = label(`Load ${NO_VALUE}`, 'di-dash-dim');
        info.add_child(this._uptime);
        info.add_child(this._load);
        col.add_child(info);

        col.add_child(this._buildProcs());
        return col;
    }

    _buildProcs() {
        const table = new St.BoxLayout({style_class: 'di-dash-procs', ...VERTICAL});
        const head = new St.BoxLayout({style_class: 'di-dash-proc-row'});
        head.add_child(label('Process', 'di-dash-proc-head', {x_expand: true}));
        head.add_child(label('CPU', 'di-dash-proc-head di-dash-proc-cpu', {x_align: Clutter.ActorAlign.END}));
        head.add_child(label('Memory', 'di-dash-proc-head di-dash-proc-mem', {x_align: Clutter.ActorAlign.END}));
        table.add_child(head);

        this._procs = [];
        for (let i = 0; i < PROC_ROWS; i++) {
            const row = new St.BoxLayout({style_class: 'di-dash-proc-row'});
            const name = label('', 'di-dash-proc-name', {x_expand: true});
            name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            const cpu = label('', 'di-dash-proc-cpu', {x_align: Clutter.ActorAlign.END});
            const mem = label('', 'di-dash-proc-mem', {x_align: Clutter.ActorAlign.END});
            [name, cpu, mem].forEach(a => row.add_child(a));
            table.add_child(row);
            this._procs.push({name, cpu, mem});
        }
        return table;
    }

    update(snap) {
        const s = snap ?? {};
        this._updateCpu(s.cpu);
        this._updateOptional(this._gpu, s.gpuPercent, formatPercent);
        // Degrees C read straight onto the 0-100 bar; the warn/crit tones (75/90) match
        // where CPUs start to throttle.
        this._updateOptional(this._temp, s.tempC, formatTemp);
        this._updateMeter(this._ram, s.mem);
        this._updateMeter(this._swap, s.swap, 'none');
        this._updateMeter(this._disk, s.disk);
        this._updateNet(s.net);
        this._uptime.text = `Up ${s.uptimeSec == null ? NO_VALUE : formatUptime(s.uptimeSec)}`;
        this._load.text = `Load ${s.load ? s.load.map(v => v.toFixed(2)).join(' ') : NO_VALUE}`;
        this._updateProcs(s.procs);
    }

    _updateCpu(cpu) {
        const percent = cpu?.percent ?? null;
        this._cpu.bar.setPercent(percent);
        this._cpu.value.text = formatPercent(percent);
        const tone = toneFor(percent ?? 0);
        this._cpuGraph.setData([cpu?.history ?? []], 100, [COLORS[tone]]);
        this._cores.setCores(cpu?.cores);
    }

    _updateMeter(meter, data, emptyText = NO_VALUE) {
        if (!data) {
            meter.bar.setPercent(0);
            meter.value.text = emptyText === 'none' ? NO_VALUE : emptyText;
            return;
        }
        meter.bar.setPercent(data.percent);
        // Systems without swap report a total of zero; "0 / 0 GiB" would read as a bug.
        meter.value.text = data.totalBytes > 0 ? formatUsage(data.usedBytes, data.totalBytes) : 'none';
    }

    // A row that exists only while its sensor reports a value.
    _updateOptional(meter, value, format) {
        meter.row.visible = value != null;
        if (value == null)
            return;
        meter.bar.setPercent(value);
        meter.value.text = format(value);
    }

    _updateNet(net) {
        this._down.text = `↓ ${formatRate(net?.rxBytesPerSec)}`;
        this._up.text = `↑ ${formatRate(net?.txBytesPerSec)}`;
        const rx = net?.rxHistory ?? [];
        const tx = net?.txHistory ?? [];
        // Autoscale with a floor so idle line noise doesn't fill the graph.
        const peak = Math.max(10 * 1024, ...rx, ...tx);
        this._netGraph.setData([rx, tx], peak);
    }

    _updateProcs(procs) {
        this._procs.forEach((row, i) => {
            const p = procs?.[i];
            row.name.text = p ? p.name : (i === 0 && !procs ? NO_VALUE : '');
            row.cpu.text = p ? `${p.cpuPercent.toFixed(1)}%` : '';
            row.mem.text = p ? formatMem(p.memBytes) : '';
        });
    }
}
