# shellcheck shell=bash
# Dynamic Island shell hook for bash (5+) and zsh.
#
# Reports commands that run longer than the threshold to the extension over D-Bus, so the
# island can show a spinner and a success/failure flash. Only the command line, exit code
# and duration are sent; output is never read. Short commands cause no D-Bus calls at all.
#
# Install: add this line to ~/.bashrc or ~/.zshrc (adjust the path):
#   source ~/.local/share/gnome-shell/extensions/dynamic-island@snehangshu2002.github.io/tools/shell-hook.sh
#
# Threshold: the extension's "Task alert threshold" preference, read once when the shell
# starts. Override with DI_TASK_THRESHOLD=<seconds> before sourcing. Disable with DI_DISABLE=1.

[ -n "${DI_DISABLE:-}" ] && return 0
# Only interactive shells with gdbus available; anything else is left untouched, silently.
case $- in *i*) ;; *) return 0 ;; esac
command -v gdbus >/dev/null 2>&1 || return 0
# Don't install twice when a shell re-sources its rc file.
[ -n "${__di_loaded:-}" ] && return 0
__di_loaded=1

__di_dir=$(cd "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")" 2>/dev/null && pwd)
if [ -z "${DI_TASK_THRESHOLD:-}" ]; then
    DI_TASK_THRESHOLD=$(gsettings --schemadir "$__di_dir/../schemas" get \
        org.gnome.shell.extensions.dynamic-island task-threshold-sec 2>/dev/null)
    DI_TASK_THRESHOLD=${DI_TASK_THRESHOLD##* }
fi
case $DI_TASK_THRESHOLD in ''|*[!0-9]*) DI_TASK_THRESHOLD=10 ;; esac

__di_n=0
__di_id=
__di_t0=
__di_cmd=
__di_sleeper=

# GVariant text for a string, so gdbus never re-interprets quotes in the command line.
__di_gv() {
    local s=${1//\\/\\\\}
    s=${s//\'/\\\'}
    REPLY="'${s}'"
}

# `--` stops gdbus reading a negative exit code (e.g. -1) as an option.
__di_call() {
    gdbus call --session --timeout 2 \
        --dest io.github.snehangshu2002.DynamicIsland \
        --object-path /io/github/snehangshu2002/DynamicIsland/Tasks \
        --method "io.github.snehangshu2002.DynamicIsland.Tasks.$1" -- "${@:2}" >/dev/null 2>&1
}

__di_watch() {
    while kill -0 $$ 2>/dev/null; do sleep 5; done
    __di_call Finish "$1" -1 0
}

__di_begin() {
    # `island run` reports itself; don't show the same command twice.
    case $1 in island\ run\ *|*/island\ run\ *) return 0 ;; esac
    __di_n=$((__di_n + 1))
    __di_id="$$-$__di_n"
    __di_now_us; __di_t0=$REPLY
    __di_gv "${1:0:200}"; __di_cmd=$REPLY
    # The sleeper only talks to D-Bus if the command is still running after the threshold
    # (precmd kills it otherwise). It also skips Start if the shell itself is gone, and after
    # Start keeps watching the shell: if the terminal is closed mid-command, a zero-length
    # Finish clears the task instead of leaving a spinner forever. ($$ is the shell's pid.)
    __di_spawn "sleep $DI_TASK_THRESHOLD && kill -0 \$\$ && __di_call Start '$__di_id' \"\$__di_cmd\" && __di_watch '$__di_id'"
    __di_sleeper=$REPLY
}

__di_end() {
    local code=$1
    [ -z "$__di_id" ] && return 0
    [ -n "$__di_sleeper" ] && kill "$__di_sleeper" 2>/dev/null
    __di_now_us
    local us=$((REPLY - __di_t0))
    if [ "$us" -ge $((DI_TASK_THRESHOLD * 1000000)) ]; then
        local sec=$((us / 1000000)).$(printf '%06d' $((us % 1000000)))
        # Start again first: harmless if the sleeper already sent it, needed if it was killed
        # mid-call. Both go in one background job so they arrive in order.
        __di_spawn "__di_call Start '$__di_id' \"\$__di_cmd\"; __di_call Finish '$__di_id' $code $sec"
    fi
    __di_id=
    __di_sleeper=
}

if [ -n "${ZSH_VERSION:-}" ]; then
    zmodload zsh/datetime 2>/dev/null || return 0
    __di_now_us() { local -i us; (( us = EPOCHREALTIME * 1000000 )); REPLY=$us; }
    __di_spawn() {
        # &! = background and disown: no job notices in the user's terminal.
        ( eval "$1" ) >/dev/null 2>&1 &!
        REPLY=$!
    }
    __di_preexec() { __di_begin "$1"; }
    __di_precmd() { __di_end $?; }
    autoload -Uz add-zsh-hook
    add-zsh-hook preexec __di_preexec
    add-zsh-hook precmd __di_precmd
elif [ -n "${BASH_VERSION:-}" ] && [ "${BASH_VERSINFO[0]}" -ge 5 ]; then
    # Leave an existing DEBUG trap (e.g. bash-preexec) alone rather than break it.
    if [ -n "$(trap -p DEBUG)" ]; then
        return 0
    fi
    __di_now_us() { REPLY=${EPOCHREALTIME//[!0-9]/}; }
    __di_spawn() {
        # Started from a command substitution, the job isn't one of the interactive shell's,
        # so no "[1] 1234" notices; $! comes back on stdout.
        REPLY=$( { ( eval "$1" ) >/dev/null 2>&1 & } ; echo $! )
    }
    __di_armed=
    __di_debug() {
        [ -z "$__di_armed" ] && return 0
        __di_armed=
        # PROMPT_COMMAND's own first command on an empty Enter is not a user command.
        [ "$BASH_COMMAND" = "__di_precmd" ] && return 0
        local h
        h=$(HISTTIMEFORMAT='' builtin history 1)
        if [[ $h =~ ^\ *[0-9]+\*?\ +(.*)$ ]]; then h=${BASH_REMATCH[1]}; else h=$BASH_COMMAND; fi
        __di_begin "$h"
    }
    __di_precmd() { __di_end $?; }
    __di_arm() { __di_armed=1; }
    trap '__di_debug' DEBUG
    if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a"* ]]; then
        PROMPT_COMMAND=(__di_precmd "${PROMPT_COMMAND[@]}" __di_arm)
    else
        PROMPT_COMMAND="__di_precmd${PROMPT_COMMAND:+; $PROMPT_COMMAND}; __di_arm"
    fi
fi
