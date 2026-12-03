"""My manual judgement of the 100 highest-QRank items: V = a place a visitor would go to; others are reasons for not.
org=organisation/institution/company/agency/unit/brand; event; admin=administrative or historic territory; settle=village/microdistrict;
transit=metro system/station/airport/rail station; work=literary work; prison; amb=ambiguous."""
L = {}
def put(tag, *qs):
    for q in qs: L[q] = tag
put('admin', 'Q2280', 'Q593230', 'Q1636191', 'Q782119')
put('transit', 'Q232164', 'Q777855', 'Q801196', 'Q1373238', 'Q2625749', 'Q27156738', 'Q27156764', 'Q2393960', 'Q2368186', 'Q4365831')
put('org', 'Q815066', 'Q76987', 'Q2418908', 'Q598783', 'Q2621941', 'Q96839130', 'Q281310', 'Q2576529', 'Q101576667', 'Q815665', 'Q1967977', 'Q42415980',
    'Q815268', 'Q4146916', 'Q2580954', 'Q1005242', 'Q2992066', 'Q3918977', 'Q1967862', 'Q108489016', 'Q4082979', 'Q11775449', 'Q2510885', 'Q2027201',
    'Q2047848', 'Q2005698', 'Q3315400', 'Q4288587', 'Q3001108', 'Q3919266', 'Q4082750', 'Q3917804', 'Q4059211', 'Q2662336', 'Q6482716', 'Q6497506', 'Q4222421')
put('event', 'Q2634583', 'Q383549', 'Q27892130', 'Q202912', 'Q108775316', 'Q4110397')
put('settle', 'Q6501893', 'Q4228181', 'Q4426975')
put('prison', 'Q98590356', 'Q6538813')
put('work', 'Q6510965')
put('amb', 'Q4295176', 'Q2384518')  # Minsk-World (a residential and shopping district), Niezaliežnasci Avenue (a street)
V = ['Q316109', 'Q2567982', 'Q971450', 'Q9708', 'Q1130487', 'Q863096', 'Q153336', 'Q1742825', 'Q875547', 'Q65125208', 'Q13668666', 'Q2588857', 'Q2561905',
     'Q3647218', 'Q2630564', 'Q2579175', 'Q2569179', 'Q1429567', 'Q1775081', 'Q2635425', 'Q1995558', 'Q2584571', 'Q7211414', 'Q2502875', 'Q1637149',
     'Q2073524', 'Q2024954', 'Q445830', 'Q2067888', 'Q4350644', 'Q1964947', 'Q14940881', 'Q1353010', 'Q2464927', 'Q3746178']
put('V', *V)
