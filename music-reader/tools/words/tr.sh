set -e
combine_tessdata -u best-eng.traineddata base/x. 2>&1 | tail -1
cat tr/*.gt.txt > all.txt; unicharset_extractor --output_unicharset my.unicharset --norm_mode 1 all.txt
merge_unicharsets my.unicharset base/x.lstm-unicharset twi.unicharset
cp ld/Latin.* ld/radical-stroke.txt ld/twi/ 2>/dev/null || true
combine_lang_model --input_unicharset twi.unicharset --script_dir ld --output_dir start --lang twi --pass_through_recoder false 2>&1 | tail -3
