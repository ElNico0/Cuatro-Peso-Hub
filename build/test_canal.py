import unittest
from canal import plan

class TestChannel(unittest.TestCase):
    def test_bootstrap(self):
        config={'etiquetaBase':'v1.0.5','reutilizarRelease':True}
        self.assertEqual(plan(config,[{'tag_name':'v1.0.3','assets':[]}]),('v1.0.5','v1.0.5'))
        release=dict(tag_name='v1.0.5',draft=False,prerelease=False,assets=[
            {'name':'Hub-indice.json'},{'name':'Cuatro-Peso-Hub-v1.0.5-Windows-x64.zip'}])
        self.assertEqual(plan(config,[release]),('v1.0.5','v1.0.6'))
        release['assets'].append({'name':'Cuatro-Peso-Hub-v1.0.6-Windows-x64.zip'})
        self.assertEqual(plan(config,[release]),('v1.0.5','v1.0.7'))
        fresh=dict(config,versionMinima='v1.0.12')
        self.assertEqual(plan(fresh,[release]),('v1.0.5','v1.0.12'))
        self.assertEqual(plan(fresh,[]),('v1.0.12','v1.0.12'))
        self.assertEqual(plan(fresh,[release,dict(tag_name='v1.0.12',assets=[])]),('v1.0.5','v1.0.13'))
        release['immutable']=True
        self.assertEqual(plan(config,[release]),('v1.0.7','v1.0.7'))
        release['immutable']=False
        release['assets'].pop(0)
        with self.assertRaises(ValueError):plan(config,[release])

if __name__=='__main__': unittest.main()
