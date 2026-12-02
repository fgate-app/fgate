"""FG-20.2 Juicity comparison; reuse the same QUIC benchmark and failure harness."""
import runpy,sys
sys.argv.extend(["--candidate","juicity"])
runpy.run_module("quic_comparison_fixture",run_name="__main__")
