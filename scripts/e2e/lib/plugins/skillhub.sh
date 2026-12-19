run_plugins_skillhub_scenario() {
  if [ "${AUROTRONE_PLUGINS_E2E_SKILLHUB:-1}" = "0" ]; then
    echo "Skipping SkillHub plugin install and uninstall (AUROTRONE_PLUGINS_E2E_SKILLHUB=0)."
  else
    echo "Testing SkillHub plugin install and uninstall..."

    start_skillhub_fixture_server() {
      local fixture_dir="$1"
      local server_log="$fixture_dir/skillhub-fixture.log"
      local server_port_file="$fixture_dir/skillhub-fixture-port"
      local server_pid_file="$fixture_dir/skillhub-fixture-pid"

      aurotrone_plugins_validate_fixture_log_print_bytes || return $?

      node scripts/e2e/lib/skillhub-fixture-server.cjs plugins "$server_port_file" >"$server_log" 2>&1 &
      local server_pid="$!"
      echo "$server_pid" >"$server_pid_file"
      aurotrone_plugins_register_fixture_pid_file "$server_pid_file"

      aurotrone_plugins_wait_fixture_port "$server_pid" "$server_port_file" "$server_log" "SkillHub fixture server"
      local readiness_status=$?
      [ "$readiness_status" -eq 0 ] || return "$readiness_status"
      export AUROTRONE_SKILLHUB_URL="http://127.0.0.1:$(cat "$server_port_file")"
      return 0
    }

    local skillhub_default_plugin_spec="skillhub:@aurotrone/plugin-e2e-fixture"
    if [[ "${AUROTRONE_PLUGINS_E2E_LIVE_SKILLHUB:-0}" = "1" ]]; then
      if [[ -z "${AUROTRONE_PLUGINS_E2E_SKILLHUB_SPEC:-}" || -z "${AUROTRONE_PLUGINS_E2E_SKILLHUB_ID:-}" ]]; then
        echo "Live SkillHub E2E requires AUROTRONE_PLUGINS_E2E_SKILLHUB_SPEC and AUROTRONE_PLUGINS_E2E_SKILLHUB_ID; the Kitchen Sink listing has been retired." >&2
        return 2
      fi
      export AUROTRONE_SKILLHUB_URL="${AUROTRONE_SKILLHUB_URL:-${SKILLHUB_URL:-https://skillhub.ai}}"
      export NPM_CONFIG_REGISTRY="${AUROTRONE_PLUGINS_E2E_LIVE_NPM_REGISTRY:-https://registry.npmjs.org/}"
    else

      if [[ -n "${AUROTRONE_SKILLHUB_URL:-}" || -n "${SKILLHUB_URL:-}" ]]; then
        echo "Ignoring ambient SkillHub URL for fixture-mode plugin E2E."
      fi
      unset AUROTRONE_SKILLHUB_URL SKILLHUB_URL
      skillhub_fixture_dir="$(mktemp -d "$AUROTRONE_PLUGINS_TMP_DIR/aurotrone-skillhub-fixture.XXXXXX")"
      start_skillhub_fixture_server "$skillhub_fixture_dir" || return "$?"
    fi

    SKILLHUB_PLUGIN_SPEC="${AUROTRONE_PLUGINS_E2E_SKILLHUB_SPEC:-$skillhub_default_plugin_spec}"
    SKILLHUB_PLUGIN_ID="${AUROTRONE_PLUGINS_E2E_SKILLHUB_ID:-aurotrone-kitchen-sink-fixture}"
    export SKILLHUB_PLUGIN_SPEC SKILLHUB_PLUGIN_ID

    node scripts/e2e/lib/plugins/assertions.mjs skillhub-preflight

    run_plugins_fixture_logged install-skillhub plugins install "$SKILLHUB_PLUGIN_SPEC"
    run_plugins_aurotrone_capture "$AUROTRONE_PLUGINS_TMP_DIR/plugins-skillhub-installed.json" plugins list --json
    run_plugins_aurotrone_capture "$AUROTRONE_PLUGINS_TMP_DIR/plugins-skillhub-inspect.json" plugins inspect "$SKILLHUB_PLUGIN_ID" --json

    node scripts/e2e/lib/plugins/assertions.mjs skillhub-installed

    aurotrone_e2e_maybe_timeout "$AUROTRONE_PLUGINS_CLI_TIMEOUT" node "$AUROTRONE_ENTRY" plugins update "$SKILLHUB_PLUGIN_ID" >"$AUROTRONE_PLUGINS_TMP_DIR/plugins-skillhub-update.log" 2>&1
    run_plugins_aurotrone_capture "$AUROTRONE_PLUGINS_TMP_DIR/plugins-skillhub-updated.json" plugins list --json
    run_plugins_aurotrone_capture "$AUROTRONE_PLUGINS_TMP_DIR/plugins-skillhub-updated-inspect.json" plugins inspect "$SKILLHUB_PLUGIN_ID" --json

    node scripts/e2e/lib/plugins/assertions.mjs skillhub-updated

    run_plugins_aurotrone_logged uninstall-skillhub plugins uninstall "$SKILLHUB_PLUGIN_SPEC" --force
    run_plugins_aurotrone_capture "$AUROTRONE_PLUGINS_TMP_DIR/plugins-skillhub-uninstalled.json" plugins list --json

    node scripts/e2e/lib/plugins/assertions.mjs skillhub-removed
  fi
}
