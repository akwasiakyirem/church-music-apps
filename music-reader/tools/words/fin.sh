C=ck/twi_1.016_1341_4900.checkpoint; echo $C
lstmtraining --stop_training --convert_to_int --continue_from $C --traineddata start/twi/twi.traineddata --model_output out/twi.traineddata 2>&1 | tail -1; ls -la out
